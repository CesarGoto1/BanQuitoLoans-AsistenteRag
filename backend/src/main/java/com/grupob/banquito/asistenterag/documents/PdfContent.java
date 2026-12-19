package com.grupob.banquito.asistenterag.documents;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import javax.imageio.ImageIO;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.apache.pdfbox.text.PDFTextStripper;

public final class PdfContent {

    public record Passage(int ordinal, int pageStart, int pageEnd, String section, String text) {}

    public record PageInfo(
        int page,
        String printedPage,
        int usefulCharacters,
        String method,
        String status
    ) {}

    public record Preview(int pages, int tokens, List<Passage> fragments, List<PageInfo> coverage) {}

    public static Preview extract(byte[] bytes, int first, Integer last, int size, int overlap) {
        if (bytes.length < 5 || !new String(bytes, 0, 5, StandardCharsets.US_ASCII).equals("%PDF-")) {
            throw new IllegalArgumentException("El contenido no es PDF");
        }
        if (size < 1 || overlap < 0 || overlap >= size) {
            throw new IllegalArgumentException("Fragmentación inválida");
        }
        try (var pdf = Loader.loadPDF(bytes)) {
            if (pdf.isEncrypted()) {
                throw new IllegalArgumentException("PDF protegido");
            }
            int end = last == null ? pdf.getNumberOfPages() : last;
            if (first < 1 || end < first || end > pdf.getNumberOfPages() || pdf.getNumberOfPages() > 2000) {
                throw new IllegalArgumentException("Rango de páginas inválido o más de 2000 páginas");
            }
            var fragments = new ArrayList<Passage>();
            var coverage = new ArrayList<PageInfo>();
            var stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            var pageLabels = pdf.getDocumentCatalog().getPageLabels();
            String[] labels = pageLabels == null ? null : pageLabels.getLabelsByPageIndices();
            String hash = DocumentStore.hash(bytes);
            int tokens = 0;
            for (int page = first; page <= end; page++) {
                stripper.setStartPage(page);
                stripper.setEndPage(page);
                String text = stripper.getText(pdf).replace("\r", "").replace("\u0000", "").strip();
                String method = "PDFBOX";
                String status = "RECUPERADA";
                if (useful(text) < 40) {
                    var recovered = ocr(pdf, page, hash);
                    if (useful(recovered) > useful(text)) {
                        text = recovered;
                        method = "OCR_SPA";
                        status = "OCR_REVISION_REQUERIDA";
                    }
                    if (useful(text) < 40) {
                        status = "OCR_PENDIENTE";
                    }
                }
                String printed = labels == null ? Integer.toString(page) : labels[page - 1];
                coverage.add(new PageInfo(page, printed, useful(text), method, status));
                if (useful(text) < 20) {
                    continue;
                }
                tokens += (text.length() + 3) / 4;
                String section = "Página física " + page + " · " + method;
                var heading = Pattern.compile(
                    "(?im)^(?:PAR-\\d+|RN-\\d+|Art[íi]culo\\s+\\d+|Art\\.\\s*\\d+|SECCI[ÓO]N|CAP[ÍI]TULO)[^\\n]*"
                ).matcher(text);
                if (heading.find()) {
                    section += " · " + heading.group().strip();
                }
                if (!printed.equals(Integer.toString(page))) {
                    section += " · Página impresa " + printed;
                }
                int start = 0;
                int max = size * 4;
                while (start < text.length()) {
                    int stop = Math.min(start + max, text.length());
                    if (stop < text.length()) {
                        int split = text.lastIndexOf("\n", stop);
                        if (split > start + max / 2) {
                            stop = split;
                        } else {
                            split = text.lastIndexOf(". ", stop);
                            if (split > start + max / 2) {
                                stop = split + 1;
                            }
                        }
                    }
                    String fragment = text.substring(start, stop).strip();
                    if (!fragment.isBlank()) {
                        fragments.add(new Passage(fragments.size(), page, page, section, fragment));
                    }
                    if (stop == text.length()) {
                        break;
                    }
                    start = Math.max(start + 1, stop - overlap * 4);
                }
            }
            if (fragments.isEmpty()) {
                throw new IllegalArgumentException(
                    "PDF sin texto recuperable. Configure OCR local en español."
                );
            }
            return new Preview(pdf.getNumberOfPages(), tokens, List.copyOf(fragments), List.copyOf(coverage));
        } catch (IllegalArgumentException e) {
            throw e;
        } catch (Exception e) {
            throw new IllegalArgumentException("PDF dañado, protegido o ilegible", e);
        }
    }

    private static int useful(String text) {
        return (int) text.codePoints().filter(Character::isLetterOrDigit).count();
    }

    private static String ocr(PDDocument pdf, int page, String hash) {
        String executable = System.getenv("RAG_OCR_COMMAND");
        if (executable == null || executable.isBlank()) {
            return "";
        }
        Path image = null;
        Path output = null;
        Process process = null;
        try {
            String configured = System.getenv("RAG_OCR_CACHE");
            Path cache = Path.of(configured == null ? "../data/ocr" : configured)
                .toAbsolutePath()
                .resolve(hash);
            Files.createDirectories(cache);
            Path saved = cache.resolve(page + "-spa-180-v1.txt");
            if (Files.isRegularFile(saved)) {
                return Files.readString(saved);
            }
            image = Files.createTempFile(cache, page + "-", ".png");
            output = Files.createTempFile(cache, page + "-", ".txt");
            var bitmap = new PDFRenderer(pdf).renderImageWithDPI(page - 1, 180);
            ImageIO.write(bitmap, "png", image.toFile());
            bitmap.flush();
            process = new ProcessBuilder(executable, image.toString(), "stdout", "-l", "spa", "--psm", "3")
                .redirectOutput(output.toFile())
                .redirectError(ProcessBuilder.Redirect.DISCARD)
                .start();
            if (!process.waitFor(90, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                return "";
            }
            if (process.exitValue() != 0) {
                return "";
            }
            String text = Files.readString(output).strip();
            Files.writeString(saved, text);
            return text;
        } catch (Exception e) {
            if (e instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            return "";
        } finally {
            if (process != null && process.isAlive()) {
                process.destroyForcibly();
            }
            for (Path path : new Path[] { image, output }) {
                if (path != null) {
                    try {
                        Files.deleteIfExists(path);
                    } catch (java.io.IOException ignored) {}
                }
            }
        }
    }

    private PdfContent() {}
}
