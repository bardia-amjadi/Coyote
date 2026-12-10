import { describe, expect, it } from 'vitest';
import { cloneNode, decodeEntities, encodeAttr, findNode, getAttr, moveNode, newNode, nudge, parseXml, removeNode, serializeXml, setAttr, XmlError, TOOLBOX, ATTRS_BY_TAG, DESIGNS, DESIGN_LOOK, STYLE_PACKS, PACK_STYLES, designOf, isContainer } from './vxml';

const SRC = `<Window ns="A.B" name="MainWindow">
    <Meta>
        <Basic title="T" width="420" height="480" />
        <Import src="VisionUI.Packages.Designs.Material" />
    </Meta>

    <!-- banner -->
    <Label text="Hello" bold="true" />

    <StackPanel orientation="horizontal" spacing="12">
        <Button text="&#8722;" style="secondary" onClick="Decrement" />
        <Button text="Count up" onClick="Increment" />
    </StackPanel>
</Window>
`;

describe('vxml', () => {
  it('round-trips a window byte for byte', () => {
    expect(serializeXml(parseXml(SRC))).toBe(SRC);
  });
  it('reads attributes and entities', () => {
    const { root } = parseXml(SRC);
    const btn = root.children[3].children[0];
    expect(getAttr(btn, 'text')).toBe('&#8722;');
    expect(decodeEntities('&#8722; &#x2212; &lt;&amp;')).toBe('− − <&');
    expect(encodeAttr('a<"b">&')).toBe('a&lt;&quot;b&quot;&gt;&amp;');
  });
  it('edits, moves and removes nodes', () => {
    const doc = parseXml(SRC);
    const [, , label, stack] = doc.root.children;
    setAttr(label, 'text', 'Bye');
    setAttr(label, 'bold', '');
    expect(serializeXml(doc)).toContain('<Label text="Bye" />');
    expect(nudge(doc.root, stack.id, -1)).toBe(true);
    expect(doc.root.children[2]).toBe(stack);
    const btn = stack.children[0];
    expect(moveNode(doc.root, btn.id, doc.root.id, 0)).toBe(true);
    expect(doc.root.children[0]).toBe(btn);
    expect(moveNode(doc.root, stack.id, stack.id, 0)).toBe(false);
    expect(moveNode(doc.root, btn.id, label.id, 0)).toBe(false); // a Label is not a container
    expect(removeNode(doc.root, btn.id)).toBe(true);
    expect(findNode(doc.root, btn.id)).toBeNull();
    const copy = cloneNode(stack);
    expect(copy.id).not.toBe(stack.id);
    expect(copy.children[0].id).not.toBe(stack.children[0].id);
  });
  it('adds nodes', () => {
    const doc = parseXml('<Window name="W" />');
    doc.root.children.push(newNode('Label', [['text', 'x']]));
    expect(serializeXml(doc)).toBe('<Window name="W">\n    <Label text="x" />\n</Window>\n');
  });
  it('reports mistakes with a line number', () => {
    expect(() => parseXml('<Window>\n<Label>\n</Window>')).toThrow(XmlError);
    expect(() => parseXml('<Window>\n text\n</Window>')).toThrow(/text between/);
    expect(() => parseXml('<Window a=1 />')).toThrow(/quoted/);
    expect(() => parseXml('')).toThrow(/root element/);
  });
});

describe('0.17 controls and design packs', () => {
  it('every toolbox tag has attribute specs, and every design a look', () => {
    for (const t of TOOLBOX) expect(ATTRS_BY_TAG[t.tag], t.tag).toBeTruthy();
    for (const d of DESIGNS) expect(DESIGN_LOOK[d], d).toBeTruthy();
    for (const p of STYLE_PACKS) expect(DESIGN_LOOK[p], p).toBeTruthy();
    for (const tag of Object.keys(PACK_STYLES)) expect(ATTRS_BY_TAG[tag], tag).toBeTruthy();
  });
  it('reads the design from both import forms', () => {
    expect(designOf('VisionUI.Designs.Nord')).toBe('Nord');
    expect(designOf('VisionUI.Packages.Designs.Material')).toBe('Material');
    expect(designOf('Nothing.Here')).toBe('Default');
  });
  it('a group box holds controls; a style import survives a round trip', () => {
    expect(isContainer(newNode('GroupBox'))).toBe(true);
    const src = '<Window ns="A" name="W">\n    <Meta>\n        <Import src="VisionUI.Designs.Nord" type="Style" />\n    </Meta>\n    <GroupBox text="G">\n        <ToggleButton text="x" />\n    </GroupBox>\n</Window>\n';
    const tree = parseXml(src);
    expect(serializeXml(tree)).toBe(src);
  });
});
