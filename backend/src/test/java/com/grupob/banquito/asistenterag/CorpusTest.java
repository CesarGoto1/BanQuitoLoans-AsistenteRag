package com.grupob.banquito.asistenterag;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import org.apache.pdfbox.cos.*;
import org.apache.pdfbox.pdmodel.*;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.*;
import org.junit.jupiter.api.Test;

class CorpusTest {

    @Test
    void generateExamples() throws Exception {
        Path dir = Path.of("../ejemplos");
        Files.createDirectories(dir);
        try (var files = Files.list(dir)) {
            for (Path text : files.filter(p -> p.toString().endsWith(".txt")).toList()) {
                String source = Files.readString(text).replace("\r", ""),
                    title = text.getFileName().toString();
                byte[] bytes = render(source, title);
                assertThat(render(source, title))
                    .as("El mismo corpus debe generar los mismos bytes")
                    .isEqualTo(bytes);
                Files.write(dir.resolve(title.replace(".txt", ".pdf")), bytes);
            }
        }
    }

    private byte[] render(String source, String title) throws Exception {
        try (var pdf = new PDDocument()) {
            var info = new PDDocumentInformation();
            info.setTitle(title);
            info.setProducer("BanQuito académico PDFBox 3.0.6");
            var date = new GregorianCalendar(TimeZone.getTimeZone("UTC"));
            date.clear();
            date.set(2026, 0, 1);
            info.setCreationDate(date);
            info.setModificationDate(date);
            pdf.setDocumentInformation(info);
            for (String body : source.split("\f")) {
                var page = new PDPage(PDRectangle.A4);
                pdf.addPage(page);
                try (var stream = new PDPageContentStream(pdf, page)) {
                    stream.beginText();
                    stream.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 11);
                    stream.setLeading(17);
                    stream.newLineAtOffset(45, 780);
                    for (String paragraph : body.strip().split("\n")) {
                        StringBuilder line = new StringBuilder();
                        for (String word : paragraph.split(" ")) {
                            if (line.length() + word.length() > 85) {
                                stream.showText(line.toString());
                                stream.newLine();
                                line.setLength(0);
                            }
                            line.append(word).append(' ');
                        }
                        stream.showText(line.toString());
                        stream.newLine();
                    }
                    stream.endText();
                }
            }
            byte[] hash = Arrays.copyOf(
                MessageDigest.getInstance("SHA-256").digest(
                    (title + source).getBytes(java.nio.charset.StandardCharsets.UTF_8)
                ),
                16
            );
            var id = new COSArray();
            id.add(new COSString(hash));
            id.add(new COSString(hash));
            pdf.getDocument().setDocumentID(id);
            var output = new ByteArrayOutputStream();
            pdf.save(output);
            return output.toByteArray();
        }
    }
}
