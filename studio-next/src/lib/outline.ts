// Outline of a window file (used by the Outline view for .xml and .xml.coy files).
import { decodeEntities, getAttr, parseXml, type VNode } from './vxml';

/** The controls of a window file as an outline: tag, id or text, and the handlers it calls. Pure, so it can be tested. */
export interface ControlRow { depth: number; tag: string; label: string; handlers: string[]; id: number }
export function controlRows(xml: string): ControlRow[] {
  let doc;
  try { doc = parseXml(xml); } catch { return []; }
  const rows: ControlRow[] = [];
  const walk = (n: VNode, depth: number) => {
    if (n.tag === 'Meta') return;
    const label = getAttr(n, 'id') ?? getAttr(n, 'text') ?? getAttr(n, 'title') ?? getAttr(n, 'name') ?? '';
    const handlers = n.attrs.filter(([k]) => /^on[A-Z]/.test(k)).map(([k, v]) => `${k}=${v}`);
    rows.push({ depth, tag: n.tag, label: decodeEntities(label), handlers, id: n.id });
    n.children.forEach((c) => walk(c, depth + 1));
  };
  walk(doc.root, 0);
  return rows;
}
