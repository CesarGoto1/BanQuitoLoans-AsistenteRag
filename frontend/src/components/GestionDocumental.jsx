import React, { useState, useEffect, useId } from "react";
export function GestionDocumental({ api, config = {}, onChange, onError }) {
  const categoryId = useId();
  const [docs, setDocs] = useState([]),
    [filter, setFilter] = useState(""),
    [page, setPage] = useState(0),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [job, setJob] = useState(null),
    [diagnostic, setDiagnostic] = useState(null),
    [detail, setDetail] = useState(null),
    [evaluation, setEvaluation] = useState(null),
    [busy, setBusy] = useState(false);
  async function load() {
    try {
      setDocs(await api.request(`/documentos?page=${page}&filtro=${encodeURIComponent(filter)}`));
    } catch (e) {
      setError(e.message);
      onError?.(e);
    }
  }
  useEffect(() => {
    load();
  }, [page, filter]);
  useEffect(() => {
    if (!job || ["COMPLETADO", "ERROR"].includes(job.state)) return;
    let live = true;
    const timer = setInterval(async () => {
      try {
        const next = await api.request(`/trabajos/${job.id}`);
        if (live) {
          setJob(next);
          if (next.state === "COMPLETADO") {
            load();
            onChange?.(next);
          }
        }
      } catch (e) {
        if (live) setError(e.message);
      }
    }, 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [job?.id, job?.state]);
  async function action(fn) {
    setError("");
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e.message);
      onError?.(e);
    } finally {
      setBusy(false);
    }
  }
  async function upload(e, simulation) {
    e.preventDefault();
    const form = e.currentTarget.closest("form");
    const data = new FormData(form);
    const id = data.get("documento");
    data.delete("documento");
    await action(async () => {
      const r = await api.request(
        simulation ? "/documentos/simulacion" : id ? `/documentos/${id}/versiones` : "/documentos",
        { method: "POST", body: data },
      );
      if (simulation)
        setNotice(
          `Simulación: ${r.pages} páginas, ${r.fragments.length} fragmentos y aproximadamente ${r.tokens} tokens. ${(r.coverage || []).filter((p) => p.method === "OCR_SPA").length} páginas con OCR; ${(r.coverage || []).filter((p) => p.status !== "RECUPERADA").length} requieren revisión. No se escribieron vectores.`,
        );
      else {
        setJob(await api.request(`/trabajos/${r.trabajo}`));
        setNotice(
          r.duplicado
            ? "Archivo ya registrado."
            : "PDF recibido. La versión anterior sigue activa hasta completar la ingesta.",
        );
        form.reset();
      }
    });
  }
  return (
    <section className="bq-rag" aria-label="Gestión documental">
      <div className="bq-title">
        <div>
          <small>ESPACIO DEL ANALISTA</small>
          <h2>{config.title || "Fuentes documentales"}</h2>
          <p>Administra versiones, vigencia y evidencia del asistente.</p>
        </div>
        <button
          className="secondary"
          onClick={() => action(async () => setDiagnostic(await api.request("/diagnostico")))}
        >
          Diagnóstico local
        </button>
      </div>
      {error && (
        <p role="alert" className="bq-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="bq-notice">
          {notice}
        </p>
      )}
      <form className="bq-card bq-grid" onSubmit={(e) => upload(e, false)}>
        <h3>Cargar PDF con texto seleccionable</h3>
        <label>
          Archivo (máximo 20 MB)
          <input required name="archivo" type="file" accept="application/pdf,.pdf" />
        </label>
        <label>
          Título
          <input required name="titulo" maxLength={200} />
        </label>
        <label>
          Categoría
          <input
            name="categoria"
            list={categoryId}
            defaultValue={config.defaultCategory || "Normativa y circulares de referencia"}
          />
          <datalist id={categoryId}>
            <option value="Política BanQuito" />
            <option value="Normativa y circulares de referencia" />
            <option value="Tarifario de referencia" />
          </datalist>
          <small>
            Use Política BanQuito para las condiciones propias del producto. Clasifique las normas y
            tarifarios externos por separado.
          </small>
        </label>
        <label>
          Versión
          <input required name="version" defaultValue="1" />
        </label>
        <label>
          Nivel de acceso
          <select name="visibilidad">
            <option value="PUBLICO">Público</option>
            <option value="INTERNO">Solo analista</option>
          </select>
        </label>
        <label>
          Vigente desde
          <input required type="date" name="desde" defaultValue="2026-01-01" />
        </label>
        <label>
          Vigente hasta
          <input
            type="date"
            name="hasta"
            onChange={(e) => {
              if (!e.target.value) e.target.removeAttribute("name");
              else e.target.name = "hasta";
            }}
          />
        </label>
        <label>
          Primera página
          <input name="primeraPagina" type="number" min="1" defaultValue="1" />
        </label>
        <label>
          Última página
          <input
            type="number"
            min="1"
            onChange={(e) => (e.target.name = e.target.value ? "ultimaPagina" : "")}
          />
        </label>
        <label>
          Documento existente (nueva versión)
          <select name="documento">
            <option value="">Crear documento</option>
            {docs.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title}
              </option>
            ))}
          </select>
        </label>
        <div className="bq-actions">
          <button disabled={busy}>Cargar e indexar</button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={(e) => {
              if (e.currentTarget.form.reportValidity()) upload(e, true);
            }}
          >
            Simular primero
          </button>
        </div>
      </form>
      {job && (
        <div className="bq-card" role="status">
          <strong>Trabajo: {job.state}</strong>
          <progress value={job.progress} max={job.total || 1} />
          <span>
            {job.progress}/{job.total} fragmentos
          </span>
          {job.error && <p>{job.error}</p>}
          {job.state === "ERROR" && (
            <button
              onClick={() =>
                action(async () => {
                  await api.request(`/trabajos/${job.id}/reintentos`, { method: "POST" });
                  setJob({ ...job, state: "PENDIENTE" });
                })
              }
            >
              Reintentar
            </button>
          )}
        </div>
      )}
      <div className="bq-toolbar">
        <label>
          Filtrar por título
          <input
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <button className="secondary" onClick={load}>
          Actualizar
        </button>
      </div>
      {!docs.length && (
        <p className="bq-empty">No hay documentos en esta página. Carga un PDF para comenzar.</p>
      )}
      <div className="bq-documents">
        {docs.map((d) => (
          <article className="bq-card" key={d.id}>
            <small>
              {d.category} · {d.visibility}
            </small>
            <h3>{d.title}</h3>
            <p>
              {d.enabled ? "Habilitado" : "Desactivado"} · Versión {d.version || "pendiente"} ·{" "}
              {d.fragments || 0} fragmentos
            </p>
            <div className="bq-actions">
              <button
                className="secondary"
                onClick={() => action(async () => setDetail(await api.request(`/documentos/${d.id}`)))}
              >
                Versiones y estado
              </button>
              <button
                className="secondary"
                onClick={() =>
                  action(() =>
                    api.request(`/documentos/${d.id}`, { method: "PATCH", body: { enabled: !d.enabled } }),
                  )
                }
              >
                {d.enabled ? "Desactivar" : "Activar"}
              </button>
              <button
                className="secondary"
                onClick={() =>
                  action(async () => {
                    const r = await api.request(`/documentos/${d.id}/reindexaciones`, { method: "POST" });
                    setJob(await api.request(`/trabajos/${r.trabajo}`));
                  })
                }
              >
                Reindexar
              </button>
              <button
                className="danger"
                onClick={() => {
                  if (window.confirm(`¿Eliminar «${d.title}», sus versiones y fragmentos?`))
                    action(() => api.request(`/documentos/${d.id}`, { method: "DELETE" }));
                }}
              >
                Eliminar
              </button>
            </div>
          </article>
        ))}
      </div>
      <div className="bq-actions">
        <button className="secondary" disabled={!page} onClick={() => setPage((p) => p - 1)}>
          Anterior
        </button>
        <span>Página {page + 1}</span>
        <button className="secondary" disabled={docs.length < 20} onClick={() => setPage((p) => p + 1)}>
          Siguiente
        </button>
      </div>
      {detail && (
        <div className="bq-card">
          <h3>{detail.title}: versiones</h3>
          <form
            className="bq-grid"
            onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              action(async () => {
                await api.request(`/documentos/${detail.id}`, {
                  method: "PATCH",
                  body: {
                    title: d.get("title"),
                    category: d.get("category"),
                    visibility: d.get("visibility"),
                    ...(detail.active_version
                      ? { valid_from: d.get("valid_from"), valid_to: d.get("valid_to") }
                      : {}),
                  },
                });
                setDetail(await api.request(`/documentos/${detail.id}`));
              });
            }}
          >
            <label>
              Título
              <input name="title" defaultValue={detail.title} required />
            </label>
            <label>
              Categoría
              <input name="category" defaultValue={detail.category} required />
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
                  Vigente desde
                  <input
                    required
                    type="date"
                    name="valid_from"
                    defaultValue={detail.versiones.find((v) => v.id === detail.active_version)?.valid_from}
                  />
                </label>
                <label>
                  Vigente hasta
                  <input
                    type="date"
                    name="valid_to"
                    defaultValue={
                      detail.versiones.find((v) => v.id === detail.active_version)?.valid_to || ""
                    }
                  />
                </label>
              </>
            )}
            <button disabled={busy}>Guardar metadatos</button>
          </form>
          {detail.cobertura?.length > 0 && (
            <details>
              <summary>Cobertura de páginas y OCR</summary>
              <p>
                La extracción de texto y la revisión del OCR se muestran por separado del progreso de
                indexación.
              </p>
              <div className="bq-coverage">
                <table>
                  <thead>
                    <tr>
                      <th>Página física</th>
                      <th>Número impreso</th>
                      <th>Método</th>
                      <th>Estado de extracción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.cobertura
                      .filter((p) => !detail.active_version || p.version_id === detail.active_version)
                      .map((p) => (
                        <tr key={`${p.version_id}-${p.page}`}>
                          <td>{p.page}</td>
                          <td>{p.printed_page}</td>
                          <td>{p.method}</td>
                          <td>{p.status}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          {detail.versiones.map((v) => (
            <div key={v.id}>
              <p>
                v{v.label} · {v.state} · {v.job_state} · {v.progress}/{v.total} · {String(v.valid_from)} –{" "}
                {v.valid_to || "sin fecha final"}
              </p>
              {v.error && <p role="alert">{v.error}</p>}
              {v.job_state === "COMPLETADO" && v.id !== detail.active_version && (
                <button
                  className="secondary"
                  onClick={() =>
                    action(async () => {
                      await api.request(`/documentos/${detail.id}/versiones/${v.id}/activacion`, {
                        method: "POST",
                      });
                      setDetail(await api.request(`/documentos/${detail.id}`));
                    })
                  }
                >
                  Activar esta versión
                </button>
              )}
              <button
                className="secondary"
                onClick={() => action(async () => setJob(await api.request(`/trabajos/${v.job_id}`)))}
              >
                Ver trabajo
              </button>
            </div>
          ))}
          <button onClick={() => setDetail(null)}>Cerrar</button>
        </div>
      )}
      {diagnostic && (
        <details className="bq-card" open>
          <summary>Diagnóstico de modelos e índice</summary>
          <pre>{JSON.stringify(diagnostic, null, 2)}</pre>
        </details>
      )}
      <form
        className="bq-card"
        onSubmit={(e) => {
          e.preventDefault();
          const pregunta = new FormData(e.currentTarget).get("pregunta");
          action(async () =>
            setEvaluation(
              await api.request("/evaluaciones", {
                method: "POST",
                body: { id: "manual", pregunta, modo: "manual" },
              }),
            ),
          );
        }}
      >
        <h3>Evaluación del asistente</h3>
        <p>Ejecuta como cliente. El informe requiere revisión manual de fidelidad y relevancia.</p>
        <label>
          Pregunta de prueba
          <input required name="pregunta" maxLength={2000} />
        </label>
        <button disabled={busy}>Evaluar</button>
        {evaluation && (
          <>
            <pre>{JSON.stringify(evaluation, null, 2)}</pre>
            <button
              type="button"
              onClick={() => {
                const a = document.createElement("a");
                a.href = URL.createObjectURL(
                  new Blob([JSON.stringify(evaluation, null, 2)], { type: "application/json" }),
                );
                a.download = "evaluacion.json";
                a.click();
                URL.revokeObjectURL(a.href);
              }}
            >
              Exportar JSON
            </button>
          </>
        )}
      </form>
    </section>
  );
}
