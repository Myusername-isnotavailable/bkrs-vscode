/**
 * Разбор HTML-фрагмента ответа addon.php в DictResult.
 *
 * Формат ответа (два случая, подтверждены фикстурами test/fixtures):
 *  1) Статья:     <div id='word_ch'><a href='...slovo.php?ch=..'>слово</a></div>
 *                 <div id='word_py'>пиньинь</div>
 *                 <div id='word_ru'>...блоки значений и примеров...</div>
 *  2) Пословный:  <a id='word_this' href='...'>запрос</a> + "пословный"
 *                 <table class='tbl_bywords'>: строка заголовков (td[i] с <a>)
 *                 и строка переводов (td.td_trans[i] с пиньинем и .not_full)
 *
 * Сырой HTML наружу не уходит: на выходе — DictResult (текст + ссылки).
 */

import { DictBlock, DictResult, DictSegment } from './model';

// ---------- Мини-дерево div-узлов ----------

interface DivNode {
  attrs: string;
  /** Дочерние div-узлы */
  children: DivNode[];
  /** "Сырой" inline-текст этого узла (включая не-div теги: b, i, a, center...) */
  raw: string;
}

/**
 * Строит дерево div-узлов из HTML-фрагмента.
 * Не-div теги остаются в raw-тексте узла (они вычищаются при извлечении текста).
 */
function parseDivTree(html: string): DivNode {
  const root: DivNode = { attrs: '', children: [], raw: '' };
  const stack: DivNode[] = [root];
  const re = /<div\b([^>]*)>|<\/div>/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const cur = stack[stack.length - 1];
    cur.raw += html.slice(last, m.index);
    last = re.lastIndex;
    if (m[1] !== undefined) {
      const node: DivNode = { attrs: m[1], children: [], raw: '' };
      cur.children.push(node);
      stack.push(node);
    } else {
      if (stack.length > 1) stack.pop();
    }
  }
  stack[0].raw += html.slice(last);
  return root;
}

function attr(node: DivNode, name: string): string | undefined {
  const re = new RegExp(`${name}\\s*=\\s*["']([^"']*)["']`, 'i');
  const m = node.attrs.match(re);
  return m ? m[1] : undefined;
}

function hasClass(node: DivNode, cls: string): boolean {
  const c = attr(node, 'class');
  return !!c && c.split(/\s+/).includes(cls);
}

// ---------- Текст ----------

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#[0-9]+;/g, '');
}

/** Инлайновые теги вычищаются, текст сохраняется. */
function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}

// ---------- Извлечение блоков значений/примеров ----------

/**
 * Обходит дерево тела статьи и собирает блоки в порядке появления.
 * Правило: узел с class "ex" — пример (не заходим внутрь);
 *          узел без div-детей — значение (leaf);
 *          иначе — рекурсия в детей (напр. .m2-обёртки, div.hidden).
 */
function collectBlocks(node: DivNode, out: DictBlock[]): void {
  if (hasClass(node, 'ex')) {
    const text = stripTags(node.raw + inlineHtml(node));
    if (text) out.push({ type: 'example', text });
    return;
  }
  if (node.children.length === 0) {
    const text = stripTags(node.raw);
    if (text) out.push({ type: 'meaning', text });
    return;
  }
  // Хвостовой inline-текст не-leaf-узла: в ответах БКРС это обычно служебная
  // ссылка "全词 >>" (её вырезаем) или пусто; ценный текст — всегда в детях.
  for (const child of node.children) collectBlocks(child, out);
  const tail = stripTags(node.raw.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, ''));
  if (tail) out.push({ type: 'meaning', text: tail });
}

/** Инлайновый HTML всех div-детей (для .ex, у которых children.length === 0 не применяется — не используется). */
function inlineHtml(node: DivNode): string {
  return node.children.map((c) => c.raw + inlineHtml(c)).join(' ');
}

function findDiv(root: DivNode, pred: (n: DivNode) => boolean): DivNode | undefined {
  for (const c of root.children) {
    if (pred(c)) return c;
    const f = findDiv(c, pred);
    if (f) return f;
  }
  return undefined;
}

function findAll(root: DivNode, pred: (n: DivNode) => boolean): DivNode[] {
  const res: DivNode[] = [];
  const walk = (n: DivNode) => {
    for (const c of n.children) {
      if (pred(c)) res.push(c);
      walk(c);
    }
  };
  walk(root);
  return res;
}

// ---------- Разбор ссылки ----------

/** Извлекает href и текст первого <a> из raw-текста узла. */
function firstLink(raw: string): { href: string; text: string } | undefined {
  const m = raw.match(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
  if (!m) return undefined;
  return { href: decodeEntities(m[1]), text: stripTags(m[2]) };
}

// ---------- Разбор td-ячеки пословного поиска ----------

interface BywordCell {
  start: number;
  end: number;
  isTranslation: boolean;
  html: string;
}

function parseBywordCells(html: string): BywordCell[] {
  const cells: BywordCell[] = [];
  const re = /<td\b([^>]*)>([\s\S]*?)<\/td>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const iMatch = m[1].match(/\bi\s*=\s*["'](\d+)\s*,\s*(\d+)["']/i);
    if (!iMatch) continue;
    cells.push({
      start: Number(iMatch[1]),
      end: Number(iMatch[2]),
      isTranslation: /td_trans/i.test(m[1]),
      html: m[2],
    });
  }
  return cells;
}

// ---------- Публичный API ----------

/** Возвращает true, если фрагмент содержит что-то похожее на словарный ответ. */
export function looksLikeDictResponse(html: string): boolean {
  return /id\s*=\s*['"]word_ch['"]|word_this|tbl_bywords/i.test(html);
}

export function parseResponse(query: string, html: string): DictResult | undefined {
  const root = parseDivTree(html);

  // --- Случай 1: статья ---
  const wordCh = findDiv(root, (n) => attr(n, 'id') === 'word_ch');
  if (wordCh) {
    const link = firstLink(wordCh.raw + inlineHtml(wordCh));
    const wordPy = findDiv(root, (n) => attr(n, 'id') === 'word_py');
    const wordRu = findDiv(root, (n) => attr(n, 'id') === 'word_ru');
    if (link && wordRu) {
      const blocks: DictBlock[] = [];
      for (const child of wordRu.children) collectBlocks(child, blocks);
      if (wordRu.children.length === 0 && stripTags(wordRu.raw)) {
        blocks.push({ type: 'meaning', text: stripTags(wordRu.raw) });
      }
      const segment: DictSegment = {
        text: link.text || query,
        url: link.href,
        pinyin: wordPy ? stripTags(wordPy.raw + inlineHtml(wordPy)) : '',
        blocks,
      };
      if (blocks.length > 0 || segment.pinyin) {
        return { kind: 'article', query, url: link.href, segments: [segment] };
      }
    }
  }

  // --- Случай 2: пословный поиск ---
  const tableMatch = html.match(/<table\b[^>]*class\s*=\s*['"][^'"]*tbl_bywords[^'"]*['"][^>]*>([\s\S]*?)<\/table>/i);
  // word_this — это <a>, а не div: вырезаем его тег целиком
  const wtTag = html.match(/<a\b[^>]*\bid\s*=\s*['"]word_this['"][^>]*>/i);
  let queryUrlFromWt = '';
  if (wtTag) {
    const hrefM = wtTag[0].match(/href\s*=\s*["']([^"']+)["']/i);
    if (hrefM) queryUrlFromWt = decodeEntities(hrefM[1]);
  }
  if (tableMatch) {
    const cells = parseBywordCells(tableMatch[1]);
    const heads = cells.filter((c) => !c.isTranslation);
    const trans = cells.filter((c) => c.isTranslation);

    // Ссылка "полная статья" на весь запрос
    let queryUrl = queryUrlFromWt;
    if (!queryUrl) {
      const m = html.match(/href\s*=\s*["'](https?:\/\/[^"']*slovo\.php\?ch=[^"']+)["']/i);
      if (m) queryUrl = decodeEntities(m[1]);
    }

    const segments: DictSegment[] = [];
    for (const h of heads) {
      const link = firstLink(h.html);
      if (!link) continue;
      const t = trans.find((c) => c.start === h.start && c.end === h.end);
      const blocks: DictBlock[] = [];
      let pinyin = '';
      if (t) {
        const cm = t.html.match(/<center>([\s\S]*?)<\/center>/i);
        if (cm) pinyin = stripTags(cm[1]);
        const nf = t.html.match(/<div\b[^>]*class\s*=\s*["'][^"']*not_full[^"']*["'][^>]*>([\s\S]*)$/i);
        const body = nf ? nf[1] : t.html;
        const bodyRoot = parseDivTree(body);
        for (const child of bodyRoot.children) collectBlocks(child, blocks);
        if (bodyRoot.children.length === 0) {
          const txt = stripTags(body);
          if (txt) blocks.push({ type: 'meaning', text: txt });
        }
      }
      segments.push({ text: link.text, url: link.href, pinyin, blocks });
    }

    if (segments.length > 0) {
      return { kind: 'byword', query, url: queryUrl, segments };
    }
  }

  return undefined;
}
