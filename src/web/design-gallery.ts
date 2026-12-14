// Development only: every platform component (public/css/platform.css) in
// every state, on one page, for visual review (npm run shots). Not served in
// production.
import { html } from '../lib/html.ts';
import { config } from '../config.ts';
import { HttpError, htmlReply, type Ctx, type Reply } from '../http/core.ts';
import { mark, wordmark } from './brand.ts';
import { ASSET_VERSION } from './layout.ts';

export function designGallery(ctx: Ctx): Reply {
  if (config.isProd) throw new HttpError(404, 'Not found');
  const swatch = (name: string, token: string) => html`<li class="mc-row"><span class="g-sw g-${name}"></span><code>--mc-${name}</code> <span class="mc-hint">${token}</span></li>`;
  const page = html`<!doctype html>
<html lang="pt-PT" class="mc">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Design system | ${config.platformName}</title>
<link rel="preload" href="/static/fonts/instrument-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/static/css/platform.css?v=${ASSET_VERSION}">
<style nonce="${ctx.nonce}">
  .g-sec { padding: var(--mc-s-12) 0; border-bottom: 1px solid var(--mc-line); }
  .g-sec > h2 { margin-bottom: var(--mc-s-6); }
  .g-sw { width: 28px; height: 28px; border-radius: 6px; border: 1px solid var(--mc-line); }
  ${['ink', 'ink-2', 'ink-3', 'paper', 'surface', 'surface-2', 'line', 'accent', 'accent-soft', 'rose', 'success', 'warning', 'danger', 'info'].map((n) => `.g-${n}{background:var(--mc-${n})}`).join('')}
  .g-grid { display: grid; gap: var(--mc-s-6); grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); align-items: start; }
  .g-sw-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
</style>
</head>
<body>
<header class="mc-container mc-spread g-sec">${wordmark('/')} <span class="mc-hint">Design system · tokens and components</span></header>
<main class="mc-container">
  <section class="g-sec"><h2 class="mc-h2">Type</h2>
    <div class="mc-stack">
      <p class="mc-display">Marque o seu dia.</p>
      <h1 class="mc-h1">O seu site, com marcações online</h1>
      <h2 class="mc-h2">Secção de painel</h2>
      <h3 class="mc-h3">Título de grupo</h3>
      <p class="mc-lede">Texto de introdução, mais largo e calmo, para explicar uma página em duas frases.</p>
      <p>Texto corrente com um <a href="#">link</a>. Ação, ação, opção: acentos portugueses com boa leitura.</p>
      <p class="mc-hint">Dica: uma explicação curta por baixo de um campo.</p>
    </div>
  </section>
  <section class="g-sec"><h2 class="mc-h2">Colour</h2>
    <ul class="g-sw-list g-grid">${swatch('ink', '#15171a')}${swatch('ink-2', '#4a4f57')}${swatch('ink-3', '#6b7079')}${swatch('paper', '#fbfbfa')}${swatch('surface', '#f2f2ef')}${swatch('surface-2', '#e9e9e4')}${swatch('line', '#e2e1dc')}${swatch('accent', '#0e4f4c petróleo')}${swatch('accent-soft', '#e4efed')}${swatch('rose', '#e8c4ba rosa-velho')}${swatch('success', '#1f6b3a')}${swatch('warning', '#8a5a00')}${swatch('danger', '#a3241b')}${swatch('info', '#1d4f7a')}</ul>
  </section>
  <section class="g-sec"><h2 class="mc-h2">Buttons</h2>
    <div class="mc-stack">
      <div class="mc-row"><button class="mc-btn">Publicar</button><button class="mc-btn mc-btn-secondary">Pré-visualizar</button><button class="mc-btn mc-btn-quiet">Cancelar</button><button class="mc-btn mc-btn-danger">Apagar</button><button class="mc-btn mc-btn-accent">Criar o meu site</button></div>
      <div class="mc-row"><button class="mc-btn mc-btn-sm">Pequeno</button><button class="mc-btn mc-btn-lg">Grande</button><button class="mc-btn" disabled>Desativado</button><button class="mc-btn" aria-busy="true">A guardar</button></div>
    </div>
  </section>
  <section class="g-sec"><h2 class="mc-h2">Fields</h2>
    <div class="mc-fields mc-fields-2">
      <label class="mc-field"><span class="mc-label">Nome do negócio</span><input class="mc-input" value="Unhas da Rita"></label>
      <label class="mc-field"><span class="mc-label">Localidade</span><select class="mc-select"><option>Braga</option><option>Porto</option></select></label>
      <label class="mc-field"><span class="mc-label">Email</span><input class="mc-input" aria-invalid="true" value="rita@"><span class="mc-error">Escreva um email completo, por exemplo rita@gmail.com.</span></label>
      <label class="mc-field"><span class="mc-label">Telemóvel</span><input class="mc-input" disabled value="+351 912 000 000"><span class="mc-hint">Usado para o botão de WhatsApp.</span></label>
      <label class="mc-field"><span class="mc-label">Sobre o negócio</span><textarea class="mc-textarea">Manicure e gelinho em casa, com hora marcada.</textarea></label>
      <div class="mc-stack">
        <label class="mc-check"><input type="checkbox" checked> <span>Trabalho em casa</span></label>
        <label class="mc-check"><input type="radio" name="g" checked> <span>Pagar no dia</span></label>
        <label class="mc-check"><input class="mc-switch" type="checkbox" checked> <span>Lembretes por email</span></label>
      </div>
    </div>
  </section>
  <section class="g-sec"><h2 class="mc-h2">Navigation</h2>
    <div class="mc-stack-lg">
      <nav class="mc-tabs"><a href="#" aria-current="page">Páginas</a><a href="#">Estilo</a><a href="#">Negócio</a><a href="#">Histórico</a></nav>
      <div class="mc-segmented" role="group"><button aria-pressed="true">Computador</button><button aria-pressed="false">Telemóvel</button></div>
      <ol class="mc-steps"><li class="done">O negócio</li><li aria-current="step">Propostas</li><li>Editar</li><li>Publicar</li></ol>
    </div>
  </section>
  <section class="g-sec"><h2 class="mc-h2">Panels, lists, tables, tags</h2>
    <div class="g-grid">
      <div class="mc-panel mc-stack"><h3 class="mc-h3">Hoje</h3>
        <ul class="mc-list"><li><span><strong>10:00</strong> Gel, mãos · Ana</span><span class="mc-tag mc-tag-success">Pago</span></li><li><span><strong>11:30</strong> Manutenção · Sofia</span><span class="mc-tag mc-tag-warning">Por pagar</span></li><li><span><strong>15:00</strong> Remoção · Inês</span><span class="mc-tag mc-tag-danger">Cancelada</span></li></ul>
      </div>
      <table class="mc-table"><thead><tr><th>Serviço</th><th>Duração</th><th>Preço</th></tr></thead><tbody><tr><td>Manicure clássica</td><td>30 min</td><td>12 €</td></tr><tr><td>Gel, mãos</td><td>45 min</td><td>20 €</td></tr><tr><td>Remoção de gel</td><td>20 min</td><td>8 €</td></tr></tbody></table>
    </div>
  </section>
  <section class="g-sec"><h2 class="mc-h2">Notices, empty state, loading</h2>
    <div class="g-grid">
      <div class="mc-stack"><div class="mc-notice mc-notice-success">Publicado. O seu site já está online.</div><div class="mc-notice mc-notice-warning">Falta o horário: sem ele ninguém consegue marcar.</div><div class="mc-notice mc-notice-danger">Não foi possível guardar. Tente outra vez.</div><div class="mc-notice">Rascunho com 3 alterações por publicar.</div></div>
      <div class="mc-empty">${mark()}<h3 class="mc-h3">Ainda sem marcações hoje</h3><p class="mc-muted">Partilhe o link do seu site no Instagram para receber as primeiras.</p><a class="mc-btn mc-btn-secondary" href="#">Copiar o link</a></div>
      <div class="mc-stack"><div class="mc-skeleton"></div><div class="mc-skeleton"></div><div class="mc-skeleton"></div></div>
    </div>
  </section>
  <section class="g-sec"><h2 class="mc-h2">Choice tiles</h2>
    <div class="mc-choices">${['Orgânico', 'Suave', 'Escuro'].map((n, i) => html`<label class="mc-choice"><input type="radio" name="dir" ${i === 0 ? 'checked' : ''}><span class="mc-skeleton" aria-hidden="true"></span><span class="mc-choice-label">${n}</span></label>`)}</div>
  </section>
</main>
</body></html>`;
  return htmlReply(page);
}
