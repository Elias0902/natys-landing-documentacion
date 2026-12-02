import { useState } from 'react';
import { asset } from '../data/content';
import { integrantes, modulos } from '../data/pruebas';
import { DocxThumbnail, PdfThumbnail } from './FileThumbnail';

const persona = Object.fromEntries(integrantes.map((p) => [p.id, p]));
const esPrincipal = (m) => persona[m.responsable]?.principal === m.id;
const evidenciasAceptacion = [
  { file: 'IMG_8833.jpg', title: 'Evidencia de aceptación · 1', type: 'image' },
  { file: 'IMG_8834.jpg', title: 'Evidencia de aceptación · 2', type: 'image' },
  { file: 'documento-pruebas-aceptacion-firmado.pdf', title: 'Pruebas de aceptación firmadas', type: 'pdf' },
];

// Si en este tiempo no llega ni un byte, la conexión se da por caída
const SIN_DATOS_MS = 30000;
const MB = (n) => (n / 1048576).toFixed(1);
const pausa = () => new Promise((r) => setTimeout(r)); // deja que React pinte el progreso

// Descarga todos los PDF a la vez. Cancela si la red se queda quieta SIN_DATOS_MS.
async function descargar(rutas, onProgreso) {
  const ctrl = new AbortController();
  let recibidos = 0;
  let total = 0;
  let conTamano = 0;
  let vigilante;
  const latido = () => {
    clearTimeout(vigilante);
    vigilante = setTimeout(() => ctrl.abort(), SIN_DATOS_MS);
  };
  const avisar = () => {
    latido();
    onProgreso(recibidos, conTamano === rutas.length ? total : 0);
  };

  latido();
  try {
    return await Promise.all(rutas.map(async (ruta) => {
      const r = await fetch(asset(ruta), { signal: ctrl.signal });
      if (!r.ok) throw new Error(`No se encontró ${ruta}`);
      const tam = Number(r.headers.get('content-length'));
      if (tam) { total += tam; conTamano += 1; }
      avisar();
      const lector = r.body.getReader();
      const partes = [];
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        partes.push(value);
        recibidos += value.length;
        avisar();
      }
      return new Blob(partes).arrayBuffer();
    }));
  } catch (e) {
    ctrl.abort();
    throw e;
  } finally {
    clearTimeout(vigilante);
  }
}

const mensajeError = (e) => {
  if (e.name === 'AbortError') return 'La conexión está muy lenta o se cortó. Intenta de nuevo.';
  if (e.name === 'TypeError') return 'Sin conexión. Revisa el wifi e intenta de nuevo.';
  return e.message;
};

// Une todos los PDF disponibles, en el orden de la lista, y descarga el resultado
function MergeButton({ onOpen }) {
  const conPdf = modulos.filter((m) => m.pdf);
  const [ocupado, setOcupado] = useState(false);
  const [estado, setEstado] = useState('');
  const [error, setError] = useState(false);

  const juntar = async () => {
    setOcupado(true);
    setError(false);
    setEstado('Conectando…');
    // pdf-lib va incluido en la web; se pide en paralelo con los informes
    const libreria = import('pdf-lib');
    libreria.catch(() => {});
    try {
      const archivos = await descargar(conPdf.map((m) => m.pdf), (llevo, total) => {
        setEstado(total
          ? `Descargando informes… ${MB(Math.min(llevo, total))} de ${MB(total)} MB`
          : `Descargando informes… ${MB(llevo)} MB`);
      });
      const { PDFDocument } = await libreria;
      const salida = await PDFDocument.create();
      salida.setTitle('Informes de pruebas · Natys · Equipo 8');
      for (const [i, bytes] of archivos.entries()) {
        setEstado(`Uniendo ${i + 1} de ${conPdf.length}: ${conPdf[i].nombre}`);
        await pausa();
        const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const paginas = await salida.copyPages(doc, doc.getPageIndices());
        paginas.forEach((pg) => salida.addPage(pg));
      }
      setEstado('Generando archivo…');
      await pausa();
      const blob = new Blob([await salida.save()], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement('a'), { href: url, download: 'informes-pruebas-natys.pdf' });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      onOpen({ title: 'Vista previa · informes de pruebas Natys', type: 'pdf', file: url, download: url });
      setEstado(`Listo: informes-pruebas-natys.pdf (${MB(blob.size)} MB) está en tus descargas.`);
    } catch (e) {
      setError(true);
      setEstado(`Error: ${mensajeError(e)}`);
    } finally {
      setOcupado(false);
    }
  };

  return (
    <div className="merge card">
      <div>
        <b>Todos los informes en un solo PDF</b>
        <small className={error ? 'merge__error' : undefined}>
          {estado || `Une los ${conPdf.length} informes disponibles: ${conPdf.map((m) => m.nombre).join(', ')}.`}
        </small>
      </div>
        <button className="btn" onClick={juntar} disabled={ocupado || !conPdf.length}>
        {ocupado ? 'Uniendo…' : error ? 'Reintentar' : 'Juntar, descargar y previsualizar'}
      </button>
    </div>
  );
}

// Página aparte (#/pruebas): un contenedor por módulo con su informe de pruebas
export function TestsPage({ onOpen, filtroInicial }) {
  const [quien, setQuien] = useState(() => (
    integrantes.some(({ id }) => id === filtroInicial) ? filtroInicial : 'todos'
  ));
  const lista = quien === 'todos'
    ? modulos
    : modulos.filter((m) => m.responsable === quien).sort((a, b) => esPrincipal(b) - esPrincipal(a));
  const activos = modulos.filter((m) => !m.nombre.includes('Próximamente'));
  const listos = activos.filter((m) => m.pdf || m.docx).length;

  const abrir = (m) => {
    const titulo = `Informe de pruebas · ${m.nombre}`;
    if (m.pdf) onOpen({ title: titulo, type: 'pdf', file: m.pdf, download: m.docx || m.pdf });
    else if (m.docx) onOpen({ title: titulo, type: 'docx', file: m.docx, download: m.docx });
  };

  return (
    <section id="pruebas" className="section page">
      <div className="container">
        <a className="back" href="#inicio">← Volver al inicio</a>
        <div className="stitle">
          <span>Pruebas · Natys</span>
          <h2>Informes de pruebas por módulo</h2>
          <p>
            Abre los informes disponibles o filtra por integrante.{' '}
            <b className="tcount">{listos} de {activos.length} listos</b>
          </p>
          <div className="plan-request plan-request--header card">
            <div>
              <b><span className="plan-request__old-label">ARCHIVO VIEJO</span> Plan maestro de pruebas y aceptación</b>
              <small>Formato anterior · se conserva como referencia</small>
            </div>
            <div className="plan-request__actions">
            <button className="btn btn--ghost" onClick={() => onOpen({
              title: 'Plan maestro de pruebas y aceptación · Solicitud Angelismar',
              type: 'docx',
              file: 'docs/materiales/plan-maestro-de-pruebas.docx',
              download: 'docs/materiales/plan-maestro-de-pruebas.docx',
            })}>Formato anterior</button>
            <button className="btn" onClick={() => onOpen({
              title: 'Plan Maestro de Pruebas · Entregable final · DOCX',
              type: 'docx',
              file: 'docs/materiales/PRO-T3_Plan_Maestro_de_Pruebas_Natys_v2.docx',
              download: 'docs/materiales/PRO-T3_Plan_Maestro_de_Pruebas_Natys_v2.docx',
            })}>Plan final · DOCX</button>
            <button className="btn" onClick={() => onOpen({
              title: 'Plan Maestro de Pruebas · Entregable final · PDF',
              type: 'pdf',
              file: 'docs/materiales/PRO-T3_Plan_Maestro_de_Pruebas_Natys_v2.pdf',
              download: 'docs/materiales/PRO-T3_Plan_Maestro_de_Pruebas_Natys_v2.pdf',
            })}>Plan final · PDF</button>
            </div>
          </div>
        </div>

        <div className="tabs">
          <button className={`tab ${quien === 'todos' ? 'is-active' : ''}`} onClick={() => setQuien('todos')}>Todos</button>
          {integrantes.map((p) => (
            <button key={p.id} className={`tab ${quien === p.id ? 'is-active' : ''}`} onClick={() => setQuien(p.id)}>
              {p.nombre.split(' ')[0]}
            </button>
          ))}
          <button className={`tab ${quien === 'evidencias' ? 'is-active' : ''}`} onClick={() => setQuien('evidencias')}>
            Evidencias
          </button>
        </div>

        <div className="docs">
          {[
            { type: 'docx', file: 'PRO-T3_Plan_Maestro_de_Pruebas_Natys_v2.docx', title: 'Plan Maestro de Pruebas · Entregable final · DOCX' },
            { type: 'pdf', file: 'PRO-T3_Plan_Maestro_de_Pruebas_Natys_v2.pdf', title: 'Plan Maestro de Pruebas · Entregable final · PDF' },
          ].map((plan) => (
            <button key={plan.type} className="doc card is-main" onClick={() => onOpen({
              title: plan.title,
              type: plan.type,
              file: `docs/materiales/${plan.file}`,
              download: `docs/materiales/${plan.file}`,
            })}>
              <div className="doc__thumb">{plan.type === 'pdf' ? <PdfThumbnail src={asset(`docs/materiales/${plan.file}`)} /> : <DocxThumbnail src={asset(`docs/materiales/${plan.file}`)} />}</div>
              <div className="doc__body">
                <b>{plan.title}</b>
                <small>Documento principal para entrega</small>
                <span className="doc__pills"><span className="pill pill--main">★ Plan final</span><span className="pill pill--ok">Entregable</span></span>
              </div>
            </button>
          ))}
          <button className="doc card is-main" onClick={() => onOpen({
            title: 'Plan de pruebas de aceptación',
            type: 'docx',
            file: 'docs/pruebas/Plan_de_Pruebas_de_Aceptacion_FINAL.docx',
            download: 'docs/pruebas/Plan_de_Pruebas_de_Aceptacion_FINAL.docx',
          })}>
            <div className="doc__thumb"><DocxThumbnail src={asset('docs/pruebas/Plan_de_Pruebas_de_Aceptacion_FINAL.docx')} /></div>
            <div className="doc__body">
              <b>Plan de pruebas de aceptación</b>
              <small>Documento general · Equipo 8</small>
              <span className="doc__pills"><span className="pill pill--main">★ Aceptación</span><span className="pill pill--ok">Informe</span></span>
            </div>
          </button>
          {quien === 'evidencias' && evidenciasAceptacion.map(({ file, title, type }) => (
            <button key={file} className="doc card" onClick={() => onOpen({
              title,
              type,
              file: `docs/pruebas/evidencias/${file}`,
              download: `docs/pruebas/evidencias/${file}`,
            })}>
              <div className="doc__thumb">
                {type === 'image' ? <img src={asset(`docs/pruebas/evidencias/${file}`)} alt={title} loading="lazy" /> : <PdfThumbnail src={asset(`docs/pruebas/evidencias/${file}`)} />}
              </div>
              <div className="doc__body">
                <b>{title}</b>
                <small>Pruebas de aceptación · documento firmado</small>
                <span className="doc__pills"><span className="pill pill--ok">Evidencia</span></span>
              </div>
            </button>
          ))}
          {quien !== 'evidencias' && lista.map((m) => {
            const listo = Boolean(m.pdf || m.docx);
            const disponible = listo || Boolean(m.plantilla);
            const futuro = m.nombre.includes('Próximamente');
            return (
              <button key={m.id} className={`doc card ${disponible ? '' : 'is-pending'} ${futuro ? 'is-future' : ''} ${esPrincipal(m) ? 'is-main' : ''}`} disabled={!disponible} onClick={() => abrir(m)}>
                <div className="doc__thumb">
                  {m.thumb ? (
                    <img src={asset(m.thumb)} alt={`Informe ${m.nombre}`} loading="lazy" />
                  ) : m.pdf ? (
                    <PdfThumbnail src={asset(m.pdf)} />
                  ) : m.docx ? (
                    <DocxThumbnail src={asset(m.docx)} />
                  ) : (
                    <span className="doc__icon">{listo ? 'DOCX' : m.plantilla ? 'DOCX' : 'TEST'}</span>
                  )}
                </div>
                <div className="doc__body">
                  <b>{m.nombre}</b>
                  <small>{persona[m.responsable]?.nombre ?? 'Sin asignar'}</small>
                  <span className="doc__pills">
                    {esPrincipal(m) && <span className="pill pill--main">★ Principal</span>}
                    <span className={`pill ${listo ? 'pill--ok' : futuro ? 'pill--soon' : ''}`}>{listo ? 'Informe' : futuro ? 'Próximamente' : m.plantilla ? 'Plantilla pendiente' : 'Pendiente'}</span>
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        <MergeButton onOpen={onOpen} />
      </div>
    </section>
  );
}

// Contenido privado: pide la clave antes de mostrar la página de pruebas
const CLAVE = 'nomelase';
const CLAVE_GUARDADA = 'natys-pruebas-ok';
const yaDesbloqueado = () => {
  try { return sessionStorage.getItem(CLAVE_GUARDADA) === '1'; } catch { return false; }
};

function Candado({ onOk }) {
  const [valor, setValor] = useState('');
  const [error, setError] = useState(false);

  const entrar = (e) => {
    e.preventDefault();
    if (valor !== CLAVE) { setError(true); return; }
    try { sessionStorage.setItem(CLAVE_GUARDADA, '1'); } catch { /* sin almacenamiento: pide la clave otra vez */ }
    onOk();
  };

  return (
    <section id="pruebas" className="section page">
      <div className="container">
        <a className="back" href="#inicio">← Volver al inicio</a>
        <div className="stitle">
          <span>Contenido privado</span>
          <h2>Pruebas · Natys</h2>
          <p>Esta sección está protegida. Escribe la clave para ver los informes.</p>
        </div>
        <form className="card merge" onSubmit={entrar}>
          <div>
            <b>Clave de acceso</b>
            <small className={error ? 'merge__error' : undefined}>
              {error ? 'Clave incorrecta. Intenta de nuevo.' : 'Ingresa la clave para continuar.'}
            </small>
          </div>
          <input
            type="password"
            value={valor}
            onChange={(e) => { setValor(e.target.value); setError(false); }}
            aria-label="Clave de acceso"
            autoFocus
          />
          <button className="btn" type="submit">Entrar</button>
        </form>
      </div>
    </section>
  );
}

export default function TestsGate({ onOpen, filtroInicial }) {
  const [ok, setOk] = useState(yaDesbloqueado);
  return ok ? <TestsPage onOpen={onOpen} filtroInicial={filtroInicial} /> : <Candado onOk={() => setOk(true)} />;
}
