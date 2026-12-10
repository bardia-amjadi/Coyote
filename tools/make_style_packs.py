#!/usr/bin/env python3
"""Writes the Vision UI design packs (vision/styles/*.xml). Run after changing the table below: python3 tools/make_style_packs.py
`--check` fails when the files are out of date (tests/run.sh runs it)."""
import os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'vision', 'styles')
# name: (title, background, foreground, accent, muted, surface, secondary, secondaryText, success, danger, warning, info, font, size, padding, spacing, buttonHeight, onAccent)
PACKS = {
 'Material':  ('Material',  '#FAFAFA', '#212121', '#6200EE', '#757575', '#FFFFFF', '#EDE7F6', '#4B00B5', '#2E7D32', '#B00020', '#ED6C02', '#0288D1', 'Segoe UI', 10, 16, 12, 40, 'white'),
 'Bootstrap': ('Bootstrap', '#FFFFFF', '#212529', '#0D6EFD', '#6C757D', '#F8F9FA', '#E9ECEF', '#212529', '#198754', '#DC3545', '#FFC107', '#0DCAF0', 'Segoe UI', 10, 16, 10, 38, 'white'),
 'Fluent':    ('Fluent',    '#F3F3F3', '#1B1B1B', '#0F6CBD', '#616161', '#FFFFFF', '#E5E5E5', '#1B1B1B', '#107C10', '#C50F1F', '#F7630C', '#0078D4', 'Segoe UI', 10, 16, 10, 36, 'white'),
 'Nord':      ('Nord',      '#2E3440', '#ECEFF4', '#88C0D0', '#9AA5B8', '#3B4252', '#434C5E', '#ECEFF4', '#A3BE8C', '#BF616A', '#EBCB8B', '#81A1C1', 'Segoe UI', 10, 16, 12, 38, 'black'),
 'Solarized': ('Solarized', '#FDF6E3', '#586E75', '#268BD2', '#93A1A1', '#EEE8D5', '#E4DDC8', '#586E75', '#859900', '#DC322F', '#B58900', '#2AA198', 'Segoe UI', 10, 16, 10, 36, 'white'),
 'Dracula':   ('Dracula',   '#282A36', '#F8F8F2', '#BD93F9', '#8F94B8', '#343746', '#44475A', '#F8F8F2', '#50FA7B', '#FF5555', '#F1FA8C', '#8BE9FD', 'Segoe UI', 10, 16, 12, 38, 'black'),
 'Sunset':    ('Sunset',    '#FFF7F0', '#3D2314', '#F4511E', '#8D6E63', '#FFFFFF', '#FFE0D1', '#9A2F0A', '#2E7D32', '#C62828', '#F9A825', '#0277BD', 'Segoe UI', 10, 16, 12, 40, 'white'),
 'Midnight':  ('Midnight',  '#0B1220', '#E5E9F0', '#6366F1', '#94A3B8', '#131C31', '#1E293B', '#E5E9F0', '#22C55E', '#EF4444', '#F59E0B', '#38BDF8', 'Segoe UI', 10, 16, 12, 40, 'white'),
}
def pack(key):
    (title, bg, fg, ac, mu, su, se, st, ok, er, wa, inf, font, size, pad, sp, bh, onac) = PACKS[key]
    n = key
    btn = lambda nm, color, text: f'  <Style ns="{n}.{nm}" base="x:Button"><Attribute background="{color}" color="{text}" /></Style>\n'
    lab = lambda nm, attrs: f'  <Style ns="{n}.{nm}" base="x:Label">{attrs}</Style>\n'
    x = f'<StylePack ns="VisionUI.Designs.{key}">\n'
    x += f'  <!-- {title}: colors, font and spacing of a window, then named styles: style="{n}.Heading" -->\n'
    x += f'  <Design name="{title}" background="{bg}" foreground="{fg}" accent="{ac}" muted="{mu}" surface="{su}" secondary="{se}" secondaryText="{st}"\n'
    x += f'          success="{ok}" danger="{er}" warning="{wa}" info="{inf}" font="{font}" fontSize="{size}" padding="{pad}" spacing="{sp}" buttonHeight="{bh}" />\n\n'
    x += lab('Heading', '<Attribute fontSize="22" bold="true" />')
    x += lab('Subheading', '<Attribute fontSize="15" bold="true" />')
    x += lab('Muted', '<Attribute color="muted" />')
    x += lab('Caption', '<Attribute fontSize="9" color="muted" />')
    x += lab('Success', '<Attribute color="success" bold="true" />')
    x += lab('Danger', '<Attribute color="danger" bold="true" />')
    x += lab('Warning', '<Attribute color="warning" bold="true" />')
    x += lab('Info', '<Attribute color="info" bold="true" />')
    x += lab('Banner', f'<Attribute background="accent" color="{onac}" fontSize="14" bold="true" valign="middle" align="center" height="52" />')
    x += '\n'
    x += btn('Primary', 'accent', onac)
    x += f'  <Style ns="{n}.Secondary" base="x:Button"><Attribute background="secondary" color="secondaryText" /></Style>\n'
    x += btn('SuccessButton', 'success', 'white') + btn('DangerButton', 'danger', 'white') + btn('WarningButton', 'warning', 'black') + btn('InfoButton', 'info', 'black')
    x += f'  <Style ns="{n}.Wide" base="x:Button"><Attribute width="stretch" /></Style>\n\n'
    x += f'  <Style ns="{n}.Card" base="x:Card"><Attribute padding="{pad}" spacing="{sp}" /></Style>\n'
    x += f'  <Style ns="{n}.Toolbar" base="x:StackPanel"><Attribute orientation="horizontal" spacing="{sp}" margin="4" /></Style>\n'
    x += f'  <Style ns="{n}.Link" base="x:Link"><Attribute color="accent" /></Style>\n'
    x += f'  <Style ns="{n}.Input" base="x:TextBox"><Attribute height="32" /></Style>\n'
    x += f'  <Style ns="{n}.Group" base="x:GroupBox"><Attribute margin="4" /></Style>\n'
    x += '</StylePack>\n'
    return x
def files(): return {f'{k}.xml': pack(k) for k in PACKS}
if __name__ == '__main__':
    fs = files()
    if '--check' in sys.argv:
        bad = [n for n, t in fs.items() if not os.path.exists(os.path.join(OUT, n)) or open(os.path.join(OUT, n), encoding='utf-8').read() != t]
        if bad: print('out of date: ' + ', '.join(bad) + ' (run python3 tools/make_style_packs.py)'); sys.exit(1)
        print('style packs up to date')
    else:
        os.makedirs(OUT, exist_ok=True)
        for n, t in fs.items(): open(os.path.join(OUT, n), 'w', encoding='utf-8', newline='\n').write(t)
        print('wrote', len(fs), 'packs to', OUT)
