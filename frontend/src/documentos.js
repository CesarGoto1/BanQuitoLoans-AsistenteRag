export const nombresEstado = {
  ACTIVA: "Disponible",
  COMPLETADO: "Disponible",
  RETIRADA: "Versión anterior",
  PROCESANDO: "Procesando",
  PENDIENTE: "Pendiente",
  ERROR: "Error",
};
export function estadoDocumento(doc) {
  return !doc.enabled ? "Inactivo" : nombresEstado[doc.job_state || doc.state] || "Pendiente";
}
export function buscarDocumentos(docs, query, state, order) {
  const clean = (text) =>
    String(text || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase();
  return docs
    .filter(
      (doc) =>
        clean(`${doc.title} ${doc.category}`).includes(clean(query)) &&
        (!state || estadoDocumento(doc) === state),
    )
    .sort((a, b) =>
      order === "nombre"
        ? a.title.localeCompare(b.title, "es", { numeric: true })
        : order === "antiguos"
          ? String(a.created_at || "").localeCompare(String(b.created_at || ""))
          : String(b.created_at || "").localeCompare(String(a.created_at || "")),
    );
}
export function validarArchivo(file) {
  if (!file.name.toLowerCase().endsWith(".pdf")) return "Selecciona un archivo PDF.";
  if (!file.size) return "El archivo está vacío.";
  if (file.size > 20 * 1024 * 1024) return "El archivo supera el límite de 20 MB.";
  return "";
}
export function fecha(valor) {
  if (!valor) return "No disponible";
  const date = new Date(valor);
  return Number.isNaN(date.getTime())
    ? "No disponible"
    : date.toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });
}
