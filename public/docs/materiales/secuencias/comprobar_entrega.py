from pathlib import Path
import hashlib, json
from pypdf import PdfReader
from PIL import Image
import generar_revision as g

out = Path(__file__).resolve().parent
manifest = json.loads((out/'trazabilidad.json').read_text(encoding='utf-8'))
g.PAGES = manifest['pages']

# Releer fuentes originales y verificar que no cambiaron durante el cierre.
for name, info in manifest['sources'].items():
    assert g.sha(g.ROOT/name) == info['sha256'], 'Cambió la fuente: '+name
assert g.sha(g.ORIGINAL) == manifest['original_sha256']
assert g.sha(out/'RegistrarPedido_original.drawio') == manifest['original_sha256']

reader = PdfReader(out/'RegistrarPedido_verificado.pdf')
assert len(reader.pages) == len(g.PAGES) == 11
messages = 0
for page, definition in zip(reader.pages, g.PAGES):
    text = page.extract_text()
    assert definition['name'].split(' · ')[0] in text
    for row in definition['rows']:
        if row['kind'] == 'message':
            assert row['step'] in text, 'Falta etiqueta en PDF: '+row['step']
            messages += 1
images = sorted((out/'previsualizaciones').glob('pagina-*.png'))
assert len(images) == 11
for image in images:
    with Image.open(image) as im:
        im.verify()

v = json.loads((out/'verificacion.json').read_text(encoding='utf-8'))
v['visual_review'] = 'Inspeccionadas las 11 páginas renderizadas; revisados actor Usuario, HTTPS, flechas, retornos, marcos, etiquetas y legibilidad. Sin cortes observados.'
v['export'] = dict(engine='draw.io Desktop, exportación PDF de todas las páginas',
                   pdf_pages=len(reader.pages), pdf_sha256=g.sha(out/'RegistrarPedido_verificado.pdf'),
                   message_labels_in_pdf=messages, png_pages=len(images),
                   https_deployed_verified=False,
                   application_sources_unchanged=True,
                   original_preserved=True)
(out/'verificacion.json').write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf-8')
v = g.verify()
deliverables = ['RegistrarPedido_verificado.drawio','RegistrarPedido_verificado.pdf',
                'RegistrarPedido_original.drawio','Informe_verificacion.html',
                'trazabilidad.json','verificacion.json','CONTINUAR.txt',
                'generar_revision.py','comprobar_entrega.py']
checks = {name:g.sha(out/name) for name in deliverables}
checks.update({str(p.relative_to(out)).replace('\\','/'):g.sha(p) for p in images})
(out/'archivos_entrega.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'pages':11,'message_labels_in_pdf':messages,'source_anchors':v['anchors_checked'],
                  'ordered_call_points':v['ordered_calls_checked'],'original_preserved':True,
                  'source_files_unchanged':True,'delivery_files':len(checks)},ensure_ascii=False))
