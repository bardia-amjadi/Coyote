import { describe, expect, it } from 'vitest';
import { controlRows } from '../lib/outline';

describe('outline of a window file', () => {
  const xml = `<Window ns="A.Windows" name="Main"><Meta><Basic title="T" /></Meta>
    <StackPanel>
      <Label text="Hello" />
      <Button id="ok" text="OK" onClick="OnOk" onDoubleClick="Twice" />
      <Table id="grid"><Column title="Name" /></Table>
    </StackPanel></Window>`;
  it('lists every control with its depth, id or text and handlers, without Meta', () => {
    const rows = controlRows(xml);
    expect(rows.map((r) => `${r.depth}:${r.tag}:${r.label}`)).toEqual(['0:Window:Main', '1:StackPanel:', '2:Label:Hello', '2:Button:ok', '2:Table:grid', '3:Column:Name']);
    expect(rows[3].handlers).toEqual(['onClick=OnOk', 'onDoubleClick=Twice']);
  });
  it('returns nothing for broken xml', () => { expect(controlRows('<Window><x></Window>')).toEqual([]); });
});
