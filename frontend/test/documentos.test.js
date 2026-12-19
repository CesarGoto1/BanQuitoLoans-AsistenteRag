import { test } from "node:test";
import assert from "node:assert/strict";
import { buscarDocumentos, estadoDocumento, validarArchivo } from "../src/documentos.js";
test("el catálogo combina búsqueda con tildes, estado y orden sin mutar los datos", () => {
  const docs = [
    {
      id: "a",
      title: "Política de pagos 10",
      category: "Crédito",
      enabled: true,
      state: "ACTIVA",
      created_at: "2026-01-02",
    },
    {
      id: "b",
      title: "Política de pagos 2",
      category: "Crédito",
      enabled: false,
      state: "ACTIVA",
      created_at: "2026-01-01",
    },
  ];
  assert.deepEqual(
    buscarDocumentos(docs, "politica", "Disponible", "nombre").map((doc) => doc.id),
    ["a"],
  );
  assert.deepEqual(
    buscarDocumentos(docs, "credito", "", "nombre").map((doc) => doc.id),
    ["b", "a"],
  );
  assert.deepEqual(
    docs.map((doc) => doc.id),
    ["a", "b"],
  );
  assert.equal(estadoDocumento({ enabled: true, state: null }), "Pendiente");
});
test("se rechazan archivos vacíos, otros formatos y tamaños que exceden el límite real", () => {
  assert.match(validarArchivo({ name: "datos.txt", size: 100 }), /PDF/);
  assert.match(validarArchivo({ name: "vacío.pdf", size: 0 }), /vacío/);
  assert.match(validarArchivo({ name: "grande.pdf", size: 20 * 1024 * 1024 + 1 }), /20 MB/);
  assert.equal(validarArchivo({ name: "válido.PDF", size: 20 * 1024 * 1024 }), "");
});
