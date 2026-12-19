import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Icono, Modal } from "./Visuales.jsx";
import { buscarDocumentos, estadoDocumento, fecha, nombresEstado, validarArchivo } from "../documentos.js";
export function GestionDocumental({ api, config = {}, onChange, onError }) {
  const [docs, setDocs] = useState([]),
    [loading, setLoading] = useState(true),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState(""),
    [order, setOrder] = useState("recientes"),
    [page, setPage] = useState(0);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [detail, setDetail] = useState(null),
    [text, setText] = useState(null),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false),
    [target, setTarget] = useState(null),
    [files, setFiles] = useState([]),
    [dragging, setDragging] = useState(false),
    [uploading, setUploading] = useState(false);
  const live = useRef(true),
    queue = useRef([]),
    polling = useRef(false),
    sending = useRef(false),
    fileInput = useRef(null);
  const categoryId = useId();
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const all = [],
        seen = new Set();
      for (let index = 0; live.current; index++) {
        const batch = await api.request(`/documentos?page=${index}`);
        if (!live.current) return;
        const fresh = batch.filter((doc) => !seen.has(doc.id));
        if (batch.length && !fresh.length)
          throw new Error("No se pudo completar el catálogo. Intenta actualizarlo.");
        fresh.forEach((doc) => {
          seen.add(doc.id);
          all.push(doc);
        });
        if (batch.length < 20) break;
      }
      if (live.current) setDocs(all);
    } catch (failure) {
      if (live.current) {
        setError(failure.message);
        onError?.(failure);
      }
    } finally {
      if (live.current) setLoading(false);
    }
  }, [api, onError]);
  useEffect(() => {
    live.current = true;
    load();
    return () => {
      live.current = false;
    };
  }, [load]);
  useEffect(() => {
    queue.current = files;
  }, [files]);
  useEffect(() => {
    const timer = setInterval(async () => {
      if (polling.current) return;
      polling.current = true;
      try {
        for (const item of queue.current.filter(
          (file) => file.job && !["COMPLETADO", "ERROR"].includes(file.job.state),
        )) {
          try {
            const next = await api.request(`/trabajos/${item.job.id}`);
            if (!live.current) return;
            setFiles((old) =>
              old.map((file) =>
                file.key === item.key
                  ? {
                      ...file,
                      job: next,
                      status: nombresEstado[next.state] || "Pendiente",
                      error: next.error || "",
                    }
                  : file,
              ),
            );
            if (["COMPLETADO", "ERROR"].includes(next.state)) {
              await load();
              if (next.state === "COMPLETADO") onChange?.(next);
            }
          } catch (failure) {
            if (live.current) setError(`No se pudo actualizar el procesamiento. ${failure.message}`);
          }
        }
      } finally {
        polling.current = false;
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [api, load, onChange]);
  const visible = buscarDocumentos(docs, query, filter, order);
  const pages = Math.max(1, Math.ceil(visible.length / 10));
  const currentPage = Math.min(page, pages - 1);
  async function action(fn, success) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      if (live.current) {
        await load();
        setNotice(success || "Cambios guardados correctamente.");
      }
    } catch (failure) {
      if (live.current) {
        setError(failure.message);
        onError?.(failure);
      }
    } finally {
      if (live.current) setBusy(false);
    }
  }
  async function openDetail(doc) {
    setError("");
    setDetail({ id: doc.id, title: doc.title, loading: true });
    setText(null);
    try {
      const value = await api.request(`/documentos/${doc.id}`);
      if (live.current) setDetail((old) => (old?.id === doc.id ? value : old));
    } catch (failure) {
      if (live.current) {
        setError(failure.message);
        setDetail(null);
      }
    }
  }
  function openUpload(doc = null) {
    setError("");
    setDetail(null);
    setTarget(doc);
    setFiles((old) => old.filter((file) => file.job));
    setUploadOpen(true);
  }
  function choose(incoming) {
    setFiles((old) => {
      const next = [...old];
      for (const file of incoming) {
        if (target && next.some((item) => !item.job)) break;
        const key = `${file.name}:${file.size}:${file.lastModified}`;
        if (next.some((item) => item.key === key)) continue;
        const failure = validarArchivo(file);
        next.push({
          key,
          file,
          title: file.name.replace(/\.pdf$/i, "").slice(0, 200),
          status: failure ? "Error" : "Listo",
          error: failure,
        });
      }
      return next;
    });
    if (fileInput.current) fileInput.current.value = "";
  }
  function updateFile(key, update) {
    if (live.current)
      setFiles((old) => old.map((file) => (file.key === key ? { ...file, ...update } : file)));
  }
  async function upload(event, simulation) {
    event.preventDefault();
    if (sending.current) return;
    const form = event.currentTarget.closest("form");
    if (!form.reportValidity()) return;
    const selected = files.filter((item) => !item.job && !validarArchivo(item.file));
    if (!selected.length) {
      setError("Selecciona al menos un PDF válido.");
      return;
    }
    sending.current = true;
    setUploading(true);
    setError("");
    const settings = new FormData(form);
    try {
      for (const item of selected) {
        const data = new FormData();
        for (const [name, value] of settings) if (value !== "") data.append(name, value);
        data.set("archivo", item.file);
        data.set("titulo", target?.title || item.title);
        updateFile(item.key, { status: simulation ? "Comprobando" : "Enviando", error: "" });
        try {
          const result = await api.request(
            simulation
              ? "/documentos/simulacion"
              : target
                ? `/documentos/${target.id}/versiones`
                : "/documentos",
            { method: "POST", body: data },
          );
          if (!live.current) return;
          if (simulation)
            updateFile(item.key, {
              status: "Listo",
              note: `${result.pages} páginas. Archivo comprobado; todavía no se ha subido.`,
            });
          else {
            const job = await api.request(`/trabajos/${result.trabajo}`);
            updateFile(item.key, {
              job,
              status: nombresEstado[job.state] || "Pendiente",
              note: result.duplicado
                ? "Ya registrado. No se creó un duplicado."
                : "Recibido. La versión anterior permanece disponible hasta completar el proceso.",
              error: job.error || "",
            });
            if (job.state === "COMPLETADO") onChange?.(job);
          }
        } catch (failure) {
          updateFile(item.key, { status: "Error", error: failure.message });
          onError?.(failure);
        }
      }
      if (!simulation) await load();
    } finally {
      sending.current = false;
      if (live.current) setUploading(false);
    }
  }
  async function retry(item) {
    if (!item.job) {
      updateFile(item.key, {
        status: "Listo",
        error: validarArchivo(item.file),
        note: "Vuelve a confirmar la subida de este archivo.",
      });
      return;
    }
    await action(async () => {
      await api.request(`/trabajos/${item.job.id}/reintentos`, { method: "POST" });
      updateFile(item.key, { job: await api.request(`/trabajos/${item.job.id}`), error: "" });
    }, "Procesamiento reanudado.");
  }
  function ask(title, message, run) {
    setConfirm({ title, message, run });
  }
  const running = files.filter(
    (item) => item.job && !["COMPLETADO", "ERROR"].includes(item.job.state),
  ).length;
  return (
    <section className="bq-ui bq-documents" aria-label="Gestión documental">
      <div className="bq-breadcrumb">
        Asistente RAG <span>/</span> Gestión documental
      </div>
      <div className="bq-page-heading">
        <div>
          <span className="bq-eyebrow">CONOCIMIENTO QUE RESPALDA</span>
          <h1>{config.title || "Gestión documental"}</h1>
          <p>Organiza las fuentes que utiliza el Asistente BanQuito para responder.</p>
        </div>
        <button type="button" className="bq-button" onClick={() => openUpload()}>
          <Icono name="upload" />
          Subir documentos
        </button>
      </div>
      {error && (
        <div className="bq-alert is-error" role="alert">
          <span>{error}</span>
          <button
            className="bq-text-button"
            onClick={() => {
              setError("");
              load();
            }}
          >
            Volver a cargar
          </button>
        </div>
      )}
      {notice && (
        <div className="bq-alert is-success" role="status">
          {notice}
        </div>
      )}
      {running > 0 && (
        <div className="bq-alert" role="status">
          {running} archivo{running > 1 ? "s" : ""} en procesamiento. Puedes seguir consultando el catálogo.
          <button className="bq-text-button" onClick={() => setUploadOpen(true)}>
            Ver progreso
          </button>
        </div>
      )}
      <div className="bq-catalog">
        <div className="bq-catalog-toolbar">
          <label className="bq-search">
            <span className="bq-sr-only">Buscar documentos</span>
            <Icono name="search" />
            <input
              value={query}
              placeholder="Buscar por nombre o categoría…"
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
            />
          </label>
          <label className="bq-filter">
            <span>Estado</span>
            <select
              aria-label="Estado"
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
                setPage(0);
              }}
            >
              <option value="">Todos los estados</option>
              {["Disponible", "Inactivo", "Pendiente", "Procesando", "Error"].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label className="bq-filter">
            <span>Ordenar</span>
            <select
              aria-label="Ordenar"
              value={order}
              onChange={(event) => {
                setOrder(event.target.value);
                setPage(0);
              }}
            >
              <option value="recientes">Más recientes</option>
              <option value="antiguos">Más antiguos</option>
              <option value="nombre">Nombre A–Z</option>
            </select>
          </label>
          <button
            className="bq-icon-button"
            aria-label="Actualizar catálogo"
            title="Actualizar catálogo"
            disabled={loading}
            onClick={load}
          >
            <Icono name="refresh" />
          </button>
        </div>
        <div className="bq-catalog-caption">
          <strong>Fuentes documentales</strong>
          <span>
            {loading ? "Actualizando…" : `${visible.length} documento${visible.length === 1 ? "" : "s"}`}
          </span>
        </div>
        {loading && !docs.length ? (
          <div className="bq-empty" role="status">
            Cargando tus documentos…
          </div>
        ) : !visible.length ? (
          <div className="bq-empty">
            <Icono name="file" />
            <h2>{docs.length ? "No encontramos coincidencias" : "Tu catálogo empieza aquí"}</h2>
            <p>
              {docs.length
                ? "Prueba otro nombre o cambia el filtro de estado."
                : "Sube un PDF para añadir una nueva fuente documental."}
            </p>
          </div>
        ) : (
          <table className="bq-doc-table">
            <thead>
              <tr>
                <th>Documento</th>
                <th>Versión</th>
                <th>Páginas</th>
                <th>Estado</th>
                <th>Fecha de registro</th>
                <th>
                  <span className="bq-sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.slice(currentPage * 10, currentPage * 10 + 10).map((doc) => (
                <tr key={doc.id}>
                  <td data-label="Documento">
                    <div className="bq-document-name">
                      <span className="bq-document-icon">
                        <Icono name="file" />
                      </span>
                      <div>
                        <button
                          type="button"
                          className="bq-document-link"
                          title={doc.title}
                          onClick={() => openDetail(doc)}
                        >
                          {doc.title}
                        </button>
                        <small>{doc.category || "Sin categoría"}</small>
                      </div>
                    </div>
                  </td>
                  <td data-label="Versión">{doc.version || "Pendiente"}</td>
                  <td data-label="Páginas">{doc.pages || "—"}</td>
                  <td data-label="Estado">
                    <span
                      className={`bq-badge ${estadoDocumento(doc) === "Disponible" ? "is-success" : estadoDocumento(doc) === "Error" ? "is-error" : ""}`}
                    >
                      {estadoDocumento(doc)}
                    </span>
                  </td>
                  <td data-label="Registro">{fecha(doc.created_at)}</td>
                  <td data-label="Acciones">
                    <div className="bq-row-actions">
                      <button
                        type="button"
                        className="bq-icon-button"
                        title="Ver detalle"
                        aria-label={`Ver detalle de ${doc.title}`}
                        onClick={() => openDetail(doc)}
                      >
                        <Icono name="eye" />
                      </button>
                      <button
                        type="button"
                        className="bq-icon-button"
                        title="Nueva versión"
                        aria-label={`Nueva versión de ${doc.title}`}
                        onClick={() => openUpload(doc)}
                      >
                        <Icono name="upload" />
                      </button>
                      <button
                        type="button"
                        className="bq-icon-button"
                        title={doc.enabled ? "Desactivar" : "Activar"}
                        aria-label={`${doc.enabled ? "Desactivar" : "Activar"} ${doc.title}`}
                        disabled={busy}
                        onClick={() =>
                          ask(
                            doc.enabled ? "Desactivar documento" : "Activar documento",
                            `¿Quieres ${doc.enabled ? "dejar de utilizar" : "volver a utilizar"} «${doc.title}» como fuente?`,
                            () =>
                              action(
                                () =>
                                  api.request(`/documentos/${doc.id}`, {
                                    method: "PATCH",
                                    body: { enabled: !doc.enabled },
                                  }),
                                "Disponibilidad actualizada.",
                              ),
                          )
                        }
                      >
                        <Icono name="power" />
                      </button>
                      <button
                        type="button"
                        className="bq-icon-button is-danger"
                        title="Eliminar"
                        aria-label={`Eliminar ${doc.title}`}
                        disabled={busy}
                        onClick={() =>
                          ask(
                            "Eliminar documento",
                            `Se eliminarán «${doc.title}», sus versiones y sus fragmentos. Esta acción no se puede deshacer.`,
                            () =>
                              action(
                                () => api.request(`/documentos/${doc.id}`, { method: "DELETE" }),
                                "Documento eliminado.",
                              ),
                          )
                        }
                      >
                        <Icono name="trash" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="bq-pagination">
          <span>
            {visible.length
              ? `${currentPage * 10 + 1}–${Math.min((currentPage + 1) * 10, visible.length)} de ${visible.length} documentos`
              : "0 documentos"}
          </span>
          <div>
            <button
              type="button"
              className="bq-icon-button"
              aria-label="Página anterior"
              disabled={!currentPage}
              onClick={() => setPage(currentPage - 1)}
            >
              <Icono name="chevron" className="bq-rotate" />
            </button>
            <span>
              Página {currentPage + 1} de {pages}
            </span>
            <button
              type="button"
              className="bq-icon-button"
              aria-label="Página siguiente"
              disabled={currentPage + 1 >= pages}
              onClick={() => setPage(currentPage + 1)}
            >
              <Icono name="chevron" />
            </button>
          </div>
        </div>
      </div>
      {uploadOpen && (
        <Modal
          title={target ? "Actualizar versión" : "Subir documentos"}
          error={error}
          onClose={() => setUploadOpen(false)}
          wide
        >
          <form onSubmit={(event) => upload(event, false)}>
            <p className="bq-muted">
              {target
                ? `Nueva versión de ${target.title}. La versión disponible se conserva durante el procesamiento.`
                : "Añade fuentes en PDF. Puedes seleccionar varios archivos; se enviarán de uno en uno."}
            </p>
            <label
              className={`bq-dropzone${dragging ? " is-dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (!uploading) choose([...event.dataTransfer.files]);
              }}
            >
              <Icono name="upload" />
              <strong>Arrastra tus archivos aquí</strong>
              <span>
                o <u>selecciona documentos</u>
              </span>
              <small>PDF · Hasta 20 MB por archivo · Máximo 2.000 páginas</small>
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,application/pdf"
                multiple={!target}
                disabled={uploading}
                aria-label="Seleccionar archivos PDF"
                onChange={(event) => choose([...event.target.files])}
              />
            </label>
            <ul className="bq-upload-list">
              {files.map((item) => (
                <li key={item.key}>
                  <Icono name="file" />
                  <div>
                    <strong>{item.file.name}</strong>
                    <small>
                      {(item.file.size / 1024 / 1024).toFixed(2)} MB · {item.status}
                    </small>
                    {!item.job && !validarArchivo(item.file) && !target && (
                      <label className="bq-file-title">
                        Título del documento
                        <input
                          required
                          maxLength={200}
                          value={item.title}
                          disabled={uploading}
                          onChange={(event) => updateFile(item.key, { title: event.target.value })}
                        />
                      </label>
                    )}
                    {item.note && <p>{item.note}</p>}
                    {item.error && (
                      <p className="bq-error-text" role="alert">
                        {item.error}
                      </p>
                    )}
                    {item.job && !["COMPLETADO", "ERROR"].includes(item.job.state) && (
                      <progress
                        aria-label={`Progreso de ${item.file.name}`}
                        max={item.job.total || undefined}
                        value={item.job.total ? item.job.progress : undefined}
                      />
                    )}
                    <span className="bq-sr-only">
                      {item.job?.total ? `${Math.round((item.job.progress / item.job.total) * 100)} %` : ""}
                    </span>
                    {item.status === "Error" && (
                      <button
                        type="button"
                        className="bq-text-button"
                        disabled={busy || uploading || !!validarArchivo(item.file)}
                        onClick={() => retry(item)}
                      >
                        Reintentar procesamiento
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="bq-icon-button"
                    aria-label={`Retirar ${item.file.name}`}
                    disabled={uploading || (!!item.job && !["COMPLETADO", "ERROR"].includes(item.job.state))}
                    onClick={() => setFiles((old) => old.filter((file) => file.key !== item.key))}
                  >
                    <Icono name="close" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="bq-form-grid">
              <label>
                Categoría
                <input
                  name="categoria"
                  list={categoryId}
                  required
                  maxLength={100}
                  defaultValue={
                    target?.category || config.defaultCategory || "Normativa y circulares de referencia"
                  }
                />
                <datalist id={categoryId}>
                  <option value="Política BanQuito" />
                  <option value="Normativa y circulares de referencia" />
                  <option value="Tarifario de referencia" />
                </datalist>
              </label>
              <label>
                Acceso
                <select name="visibilidad" defaultValue={target?.visibility || "PUBLICO"}>
                  <option value="PUBLICO">Público para clientes</option>
                  <option value="INTERNO">Solo analista</option>
                </select>
              </label>
              <label>
                Versión
                <input name="version" required maxLength={50} defaultValue="1" />
              </label>
              <label>
                Fecha de inicio
                <input
                  name="desde"
                  type="date"
                  required
                  defaultValue={new Date().toISOString().slice(0, 10)}
                />
              </label>
            </div>
            <details className="bq-upload-options">
              <summary>Fechas y páginas opcionales</summary>
              <div className="bq-form-grid">
                <label>
                  Fecha de fin
                  <input type="date" name="hasta" />
                </label>
                <label>
                  Primera página
                  <input type="number" name="primeraPagina" min="1" defaultValue="1" />
                </label>
                <label>
                  Última página
                  <input type="number" name="ultimaPagina" min="1" />
                </label>
              </div>
            </details>
            <p className="bq-field-help">
              Clasifica las condiciones propias como Política BanQuito y los tarifarios externos como
              referencia.
            </p>
            <div className="bq-form-actions">
              <button
                type="button"
                className="bq-button is-secondary"
                disabled={uploading || !files.some((file) => !file.job && !validarArchivo(file.file))}
                onClick={(event) => upload(event, true)}
              >
                Comprobar archivos
              </button>
              <button
                className="bq-button"
                disabled={uploading || !files.some((file) => !file.job && !validarArchivo(file.file))}
              >
                {uploading ? "Procesando archivos…" : "Confirmar subida"}
                <Icono name="upload" />
              </button>
            </div>
          </form>
        </Modal>
      )}
      {detail && (
        <Modal error={error} title="Detalle del documento" onClose={() => setDetail(null)} wide>
          {detail.loading ? (
            <p role="status">Cargando detalle…</p>
          ) : (
            <>
              <div className="bq-detail-title">
                <span className="bq-document-icon">
                  <Icono name="file" />
                </span>
                <div>
                  <h3>{detail.title}</h3>
                  <p className="bq-muted">{detail.category}</p>
                </div>
              </div>
              <div className="bq-detail-facts">
                <span>
                  <small>Acceso</small>
                  {detail.visibility === "PUBLICO" ? "Público para clientes" : "Solo analista"}
                </span>
                <span>
                  <small>Páginas</small>
                  {detail.versiones.find((version) => version.id === detail.active_version)?.pages ||
                    "Pendiente"}
                </span>
                <span>
                  <small>Estado</small>
                  {detail.enabled ? "Activo" : "Inactivo"}
                </span>
              </div>
              <p className="bq-field-help">
                La API permite consultar el texto extraído. No ofrece previsualización ni descarga del PDF
                original.
              </p>
              <div className="bq-form-actions">
                <button
                  type="button"
                  className="bq-button is-secondary"
                  onClick={async () => {
                    try {
                      setText(await api.request(`/documentos/${detail.id}/fragmentos`));
                    } catch (failure) {
                      setError(failure.message);
                    }
                  }}
                >
                  Ver texto disponible
                </button>
                <button type="button" className="bq-button is-secondary" onClick={() => openUpload(detail)}>
                  Nueva versión
                </button>
                <button
                  type="button"
                  className="bq-button is-secondary"
                  disabled={busy}
                  onClick={() =>
                    ask(
                      "Reindexar documento",
                      "Se actualizará el procesamiento. La versión anterior seguirá disponible hasta completar la nueva.",
                      () =>
                        action(async () => {
                          const result = await api.request(`/documentos/${detail.id}/reindexaciones`, {
                            method: "POST",
                          });
                          const job = await api.request(`/trabajos/${result.trabajo}`);
                          setFiles((old) => [
                            ...old,
                            {
                              key: `trabajo:${job.id}`,
                              file: { name: detail.title, size: 0 },
                              title: detail.title,
                              status: nombresEstado[job.state],
                              job,
                            },
                          ]);
                        }, "Procesamiento solicitado."),
                    )
                  }
                >
                  <Icono name="refresh" />
                  Reindexar
                </button>
              </div>
              {text && (
                <details className="bq-text-preview" open>
                  <summary>
                    Texto extraído ({text.length}{" "}
                    {text.length === 1 ? "fragmento disponible" : "fragmentos disponibles"})
                  </summary>
                  {text.slice(0, 30).map((fragment, index) => (
                    <article key={fragment.id || index}>
                      <small>
                        Página {fragment.page_start || fragment.pagina} ·{" "}
                        {fragment.section || fragment.seccion || "Documento"}
                      </small>
                      <p>{fragment.content || fragment.extracto}</p>
                    </article>
                  ))}
                  {text.length > 30 && (
                    <p>Se muestran los primeros 30 fragmentos para facilitar la lectura.</p>
                  )}
                </details>
              )}
              <details className="bq-detail-section">
                <summary>Editar datos del documento</summary>
                <form
                  className="bq-form-grid"
                  key={detail.id}
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    action(async () => {
                      await api.request(`/documentos/${detail.id}`, {
                        method: "PATCH",
                        body: {
                          title: data.get("title"),
                          category: data.get("category"),
                          visibility: data.get("visibility"),
                          ...(detail.active_version
                            ? { valid_from: data.get("valid_from"), valid_to: data.get("valid_to") }
                            : {}),
                        },
                      });
                      setDetail(await api.request(`/documentos/${detail.id}`));
                    });
                  }}
                >
                  <label>
                    Título
                    <input name="title" required maxLength={200} defaultValue={detail.title} />
                  </label>
                  <label>
                    Categoría
                    <input name="category" required maxLength={100} defaultValue={detail.category} />
                  </label>
                  <label>
                    Acceso
                    <select name="visibility" defaultValue={detail.visibility}>
                      <option value="PUBLICO">Público</option>
                      <option value="INTERNO">Solo analista</option>
                    </select>
                  </label>
                  {detail.active_version && (
                    <>
                      <label>
                        Fecha de inicio
                        <input
                          name="valid_from"
                          type="date"
                          required
                          defaultValue={
                            detail.versiones.find((version) => version.id === detail.active_version)
                              ?.valid_from
                          }
                        />
                      </label>
                      <label>
                        Fecha de fin
                        <input
                          name="valid_to"
                          type="date"
                          defaultValue={
                            detail.versiones.find((version) => version.id === detail.active_version)
                              ?.valid_to || ""
                          }
                        />
                      </label>
                    </>
                  )}
                  <button className="bq-button" disabled={busy}>
                    Guardar cambios
                  </button>
                </form>
              </details>
              <section className="bq-detail-section">
                <h3>Versiones y procesamiento</h3>
                {detail.versiones.map((version) => (
                  <div className="bq-version" key={version.id}>
                    <div>
                      <strong>Versión {version.label}</strong>
                      <span className="bq-badge">
                        {version.id === detail.active_version
                          ? "Versión en uso"
                          : nombresEstado[version.job_state || version.state] || "Pendiente"}
                      </span>
                    </div>
                    <p>
                      {version.pages} páginas · {nombresEstado[version.job_state] || "Pendiente"}
                      {version.total
                        ? ` · ${version.progress} de ${version.total} fragmentos procesados`
                        : ""}
                    </p>
                    {version.error && (
                      <p role="alert" className="bq-error-text">
                        {version.error}
                      </p>
                    )}
                    {version.job_state === "COMPLETADO" && version.id !== detail.active_version && (
                      <button
                        className="bq-text-button"
                        disabled={busy}
                        onClick={() =>
                          ask(
                            "Activar versión",
                            `La versión ${version.label} se utilizará para las próximas consultas.`,
                            () =>
                              action(async () => {
                                await api.request(
                                  `/documentos/${detail.id}/versiones/${version.id}/activacion`,
                                  { method: "POST" },
                                );
                                setDetail(await api.request(`/documentos/${detail.id}`));
                              }),
                          )
                        }
                      >
                        Activar versión
                      </button>
                    )}
                    {version.job_state === "ERROR" && (
                      <button
                        className="bq-text-button"
                        disabled={busy}
                        onClick={() =>
                          action(async () => {
                            await api.request(`/trabajos/${version.job_id}/reintentos`, { method: "POST" });
                            const job = await api.request(`/trabajos/${version.job_id}`);
                            setFiles((old) => [
                              ...old,
                              {
                                key: `reintento:${job.id}`,
                                file: { name: detail.title, size: 0 },
                                job,
                                status: "Pendiente",
                              },
                            ]);
                            setDetail(await api.request(`/documentos/${detail.id}`));
                          }, "Procesamiento reanudado.")
                        }
                      >
                        Reintentar procesamiento
                      </button>
                    )}
                  </div>
                ))}
              </section>
              {!!detail.cobertura?.length && (
                <details className="bq-detail-section">
                  <summary>Cobertura de las páginas</summary>
                  <p>
                    {
                      detail.cobertura.filter(
                        (entry) =>
                          entry.version_id === detail.active_version && entry.status === "RECUPERADA",
                      ).length
                    }{" "}
                    páginas con texto disponible.{" "}
                    {
                      detail.cobertura.filter(
                        (entry) =>
                          entry.version_id === detail.active_version && entry.status !== "RECUPERADA",
                      ).length
                    }{" "}
                    pendientes de revisión.
                  </p>
                  <div className="bq-coverage">
                    <table>
                      <thead>
                        <tr>
                          <th>Página</th>
                          <th>Extracción</th>
                          <th>Revisión</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.cobertura
                          .filter((entry) => entry.version_id === detail.active_version)
                          .map((entry) => (
                            <tr key={entry.page}>
                              <td>{entry.page}</td>
                              <td>{entry.method === "OCR_SPA" ? "Lectura de imagen" : "Texto PDF"}</td>
                              <td>
                                {entry.status === "RECUPERADA" ? "Texto disponible" : "Revisión pendiente"}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </>
          )}
        </Modal>
      )}
      {confirm && (
        <Modal title={confirm.title} onClose={() => setConfirm(null)}>
          <p>{confirm.message}</p>
          <div className="bq-form-actions">
            <button className="bq-button is-secondary" type="button" onClick={() => setConfirm(null)}>
              Cancelar
            </button>
            <button
              className={`bq-button${confirm.title === "Eliminar documento" ? " is-danger" : ""}`}
              type="button"
              disabled={busy}
              onClick={async () => {
                const run = confirm.run;
                setConfirm(null);
                await run();
              }}
            >
              Confirmar
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
