package com.grupob.banquito.asistenterag;

import static org.assertj.core.api.Assertions.*;

import com.grupob.banquito.asistenterag.documents.PdfContent;
import java.nio.file.*;
import org.junit.jupiter.api.Test;

class RealCorpusTest {

    @Test
    void longBookAndScannedPagesPreservePhysicalCoverage() throws Exception {
        Path corpus = Path.of(
            System.getenv().getOrDefault("RAG_CORPUS_DIR", "../datos/corpus/BanQuito-AsistenteVirtual-GrupoB")
        );
        Path book = corpus.resolve("1. LIBROI-Codificacion-JPRFM.pdf");
        org.junit.jupiter.api.Assumptions.assumeTrue(Files.exists(book));
        var preview = PdfContent.extract(Files.readAllBytes(book), 1, null, 400, 50);
        assertThat(preview.pages()).isEqualTo(984);
        assertThat(preview.coverage()).hasSize(984);
        assertThat(preview.fragments()).allSatisfy(p -> {
            assertThat(p.pageStart()).isBetween(1, 984);
            assertThat(p.pageEnd()).isEqualTo(p.pageStart());
            assertThat(p.text().length()).isLessThanOrEqualTo(1600);
        });
        if (System.getenv("RAG_OCR_COMMAND") != null) {
            assertThat(
                preview
                    .coverage()
                    .stream()
                    .filter(p -> p.page() == 480)
                    .findFirst()
                    .orElseThrow()
                    .method()
            ).isEqualTo("OCR_SPA");
            assertThat(preview.coverage()).noneMatch(p -> p.status().equals("OCR_PENDIENTE"));
        }
        assertThat(PdfContent.extract(Files.readAllBytes(book), 984, 984, 400, 50).fragments()).allMatch(
            p -> p.pageStart() == 984
        );
    }
}
