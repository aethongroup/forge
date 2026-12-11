"""Cascade solver: which of the chip rules on the Forge page ever win?

Read-only. It takes facts captured from the live page and does the arithmetic CSS does. It never writes to
the page: an earlier attempt to test a rule by emptying it in the live CSSOM corrupted the stylesheet (the
.chip rule came back empty and the page fell back to a browser-default button), and every rule after that
would have read "no change" for the wrong reason.

The question per rule: does any declaration in it win the cascade for any chip element on the page (or for
that chip's ::before / ::after), in any state the page can be in (normal, .on, [disabled])? A rule that
never wins cannot change what anyone sees.

The model is checked before it is believed: every winning declaration whose value is comparable must equal
what the browser renders for that chip in that state. Below the floor it exits 3 and prints nothing about
rules, because a model that cannot reproduce the page has no business judging a rule.
"""
import json
import os
import re
import sys

CAP_PATH = os.environ.get('CAP', '/tmp/cap5.json')
CAP = json.load(open(CAP_PATH))
CHAIN = CAP['chains']
LABELS = CAP['labels']
RULES_RAW = CAP['rules']
PROPS = CAP['props']
OBS = CAP['observed']
VARS = json.load(open(os.environ.get('VARS', '/tmp/vars.json')))
STATES = ['normal', 'on', 'disabled']
CONTEXTS = [None, 'before', 'after']

PSEUDO_ELEMENTS = {'before', 'after'}
COLOUR = re.compile(r'^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|transparent|currentcolor|var\(--[\w-]+\))$', re.I)
STYLES = {'none', 'solid', 'dashed', 'dotted', 'double', 'groove', 'ridge', 'inset', 'outset', 'hidden'}

SHORTHANDS = {
    'background': ['background-color', 'background-image', 'background-position-x', 'background-position-y',
                   'background-size', 'background-repeat', 'background-attachment', 'background-origin',
                   'background-clip'],
    'border': ['border-top-width', 'border-top-style', 'border-top-color', 'border-right-width',
               'border-right-style', 'border-right-color', 'border-bottom-width', 'border-bottom-style',
               'border-bottom-color', 'border-left-width', 'border-left-style', 'border-left-color',
               'border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset',
               'border-image-repeat'],
    'border-top': ['border-top-width', 'border-top-style', 'border-top-color'],
    'border-bottom': ['border-bottom-width', 'border-bottom-style', 'border-bottom-color'],
    'border-radius': ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius',
                      'border-bottom-left-radius'],
    'padding': ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
    'margin': ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
    'font': ['font-style', 'font-weight', 'font-size', 'line-height', 'font-family'],
    'flex': ['flex-grow', 'flex-shrink', 'flex-basis'],
    'transition': ['transition-property', 'transition-duration', 'transition-timing-function',
                   'transition-delay'],
    'outline': ['outline-width', 'outline-style', 'outline-color'],
    'gap': ['row-gap', 'column-gap'],
    'overflow': ['overflow-x', 'overflow-y'],
}


def split_decls(css):
    out, depth, cur = [], 0, ''
    for ch in css:
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == ';' and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += ch
    if cur.strip():
        out.append(cur)
    decls = []
    for d in out:
        if ':' not in d:
            continue
        prop, val = d.split(':', 1)
        prop, val = prop.strip().lower(), val.strip()
        imp = ''
        if re.search(r'!\s*important\s*$', val):
            imp, val = 'important', re.sub(r'!\s*important\s*$', '', val).strip()
        if val in ('initial', 'unset', 'revert', 'revert-layer'):
            continue
        decls.append((prop, val, imp))
    return decls


def box_values(v):
    t = v.split()
    if len(t) == 1:
        return [t[0]] * 4
    if len(t) == 2:
        return [t[0], t[1], t[0], t[1]]
    if len(t) == 3:
        return [t[0], t[1], t[2], t[1]]
    return t[:4]


def expand(prop, val):
    out = {}
    if prop in ('padding', 'margin'):
        for name, v in zip(['top', 'right', 'bottom', 'left'], box_values(val)):
            out['%s-%s' % (prop, name)] = v
    elif prop == 'border-radius':
        for name, v in zip(['border-top-left-radius', 'border-top-right-radius',
                            'border-bottom-right-radius', 'border-bottom-left-radius'],
                           box_values(val.split('/')[0].strip())):
            out[name] = v
    elif prop in ('border', 'border-top', 'border-bottom'):
        sides = ['top', 'right', 'bottom', 'left'] if prop == 'border' else [prop.split('-')[1]]
        for tok in val.split():
            for side in sides:
                if re.fullmatch(r'[\d.]+px|thin|medium|thick|0', tok):
                    out['border-%s-width' % side] = tok
                elif tok.lower() in STYLES:
                    out['border-%s-style' % side] = tok
                elif COLOUR.match(tok):
                    out['border-%s-color' % side] = tok
    elif prop == 'background':
        for tok in val.split():
            if COLOUR.match(tok):
                out['background-color'] = tok
                break
    elif prop == 'flex':
        t = val.split()
        if len(t) == 1:
            if t[0] == 'none':
                out.update({'flex-grow': '0', 'flex-shrink': '0', 'flex-basis': 'auto'})
            elif t[0] == 'auto':
                out.update({'flex-grow': '1', 'flex-shrink': '1', 'flex-basis': 'auto'})
            elif re.fullmatch(r'[\d.]+', t[0]):
                out.update({'flex-grow': t[0], 'flex-shrink': '1', 'flex-basis': '0%'})
            else:
                out['flex-basis'] = t[0]
        elif len(t) == 2:
            out.update({'flex-grow': t[0], 'flex-shrink': t[1], 'flex-basis': '0%'})
        else:
            out.update({'flex-grow': t[0], 'flex-shrink': t[1], 'flex-basis': t[2]})
    elif prop == 'gap':
        t = val.split()
        out['row-gap'] = t[0]
        out['column-gap'] = t[1] if len(t) > 1 else t[0]
    return out


def parse_selector(s):
    pseudo_el = None
    compounds = []
    for chunk in s.split():
        tag = re.match(r'^([a-zA-Z][\w-]*)', chunk)
        ids = re.findall(r'#([\w-]+)', chunk)
        classes = re.findall(r'\.([\w-]+)', chunk)
        attrs = re.findall(r'\[([\w-]+)(?:=["\']?([^"\'\]]*)["\']?)?\]', chunk)
        pseudos = re.findall(r'(?<!:):([\w-]+)(?:\(([^)]*)\))?', chunk)
        for pe in re.findall(r'::([\w-]+)', chunk):
            if pe in PSEUDO_ELEMENTS:
                pseudo_el = pe
        compounds.append({'tag': tag.group(1).lower() if tag else None, 'ids': ids, 'classes': classes,
                          'attrs': attrs,
                          'pseudos': [(n, a) for n, a in pseudos if n not in PSEUDO_ELEMENTS]})
    return {'compounds': compounds, 'pseudo_el': pseudo_el}


def selector_list(sel):
    parts, depth, cur = [], 0, ''
    for ch in sel:
        if ch == '(':
            depth += 1
        elif ch == ')':
            depth -= 1
        if ch == ',' and depth == 0:
            parts.append(cur)
            cur = ''
        else:
            cur += ch
    parts.append(cur)
    return [parse_selector(p.strip()) for p in parts if p.strip()]


def specificity(parsed):
    a = b = c = 0
    for comp in parsed['compounds']:
        a += len(comp['ids'])
        b += len(comp['classes']) + len(comp['attrs']) + len(comp['pseudos'])
        c += 1 if comp['tag'] else 0
    if parsed['pseudo_el']:
        c += 1
    return (a, b, c)


def compound_matches(comp, el, state):
    if comp['tag'] and comp['tag'] != el['tag']:
        return False
    if any(i not in el['id'] for i in comp['ids']):
        return False
    if any(c not in el['cls'] for c in comp['classes']):
        return False
    for name, val in comp['attrs']:
        if name == 'disabled':
            if state != 'disabled':
                return False
            continue
        if name not in el['attrs']:
            return False
        if val not in ('', None) and el['attrs'][name] != val:
            return False
    for name, _arg in comp['pseudos']:
        if name == 'hover' and state != 'hover':
            return False
        if name == 'active' and state != 'active':
            return False
        if name == 'disabled' and state != 'disabled':
            return False
        if name not in ('hover', 'active', 'disabled'):
            return False
    return True


def matches(parsed, path, state, want_pseudo):
    if parsed['pseudo_el'] != want_pseudo:
        return False
    comps = parsed['compounds']

    def walk(ci, ei):
        if ci < 0:
            return True
        if ei < 0:
            return False
        if compound_matches(comps[ci], path[ei], state):
            if ci == 0 or walk(ci - 1, ei - 1):
                return True
        return walk(ci, ei - 1)
    return walk(len(comps) - 1, len(path) - 1)


INLINE = CAP['inline']

rules = []
for r in RULES_RAW:
    decls = split_decls(r['css'])
    declared = {p for p, _v, _i in decls}
    expanded = []
    shorthand_props = set()
    for prop, val, imp in decls:
        expanded.append((prop, val, imp))
        if prop in SHORTHANDS:
            shorthand_props.add(prop)
            for longhand, lv in expand(prop, val).items():
                if longhand not in declared:
                    expanded.append((longhand, lv, imp))
    rules.append({'i': r['i'], 'sheet': r['sheet'], 'media': r['media'], 'mediaApplies': r['mediaApplies'],
                  'sel': r['sel'], 'decls': expanded,
                  'parsed': [(p, specificity(p)) for p in selector_list(r['sel'])],
                  'from_shorthand': {l for p in shorthand_props for l in SHORTHANDS[p]}})

for ei, css in enumerate(INLINE):
    if not css.strip():
        continue
    decls = split_decls(css)
    declared = {p for p, _v, _i in decls}
    expanded = []
    shorthand_props = set()
    for prop, val, imp in decls:
        expanded.append((prop, val, imp))
        if prop in SHORTHANDS:
            shorthand_props.add(prop)
            for longhand, lv in expand(prop, val).items():
                if longhand not in declared:
                    expanded.append((longhand, lv, imp))
    rules.append({'i': 'inline:%d' % ei, 'sheet': 'inline', 'media': '', 'mediaApplies': True,
                  'sel': 'style attribute', 'decls': expanded,
                  'parsed': [], 'inline_for': ei,
                  'from_shorthand': {l for p in shorthand_props for l in SHORTHANDS[p]}})

by_prop = {}
rule_by_id = {r['i']: r for r in rules}
for r in rules:
    if not r['mediaApplies']:
        continue
    for prop, _v, _i in r['decls']:
        by_prop.setdefault(prop, []).append(r)


def chain_for(ei, state):
    path = [dict(el) for el in CHAIN[ei]]
    if state == 'on':
        path[-1]['cls'] = list(path[-1]['cls']) + ['on']
    if state == 'disabled':
        path[-1]['attrs'] = dict(path[-1]['attrs'], disabled='')
    return path


def winner(ei, state, prop, pseudo):
    best = None
    for r in by_prop.get(prop, ()):
        decl = next(d for d in r['decls'] if d[0] == prop)
        if r.get('inline_for') is not None:
            if r['inline_for'] != ei or pseudo is not None:
                continue
            spec = (1, 0, 0, 0)
        else:
            spec = max((s for p, s in r['parsed'] if matches(p, chain_for(ei, state), state, pseudo)), default=None)
            if spec is None:
                continue
        key = (1 if decl[2] == 'important' else 0, spec, 9999 if r.get('inline_for') is not None else r['i'])
        if best is None or key > best[0]:
            best = (key, r['i'], decl)
    return best


def norm(v):
    v = (v or '').strip().lower()
    m = re.fullmatch(r'var\((--[\w-]+)\)', v)
    if m:
        resolved = VARS.get(m.group(1), '')
        return norm(resolved) if resolved and resolved.strip().lower() != v else v
    if re.fullmatch(r'#([0-9a-f]{3}|[0-9a-f]{6})', v):
        h = v[1:]
        if len(h) == 3:
            h = ''.join(ch * 2 for ch in h)
        return 'rgb(%d, %d, %d)' % tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    m = re.fullmatch(r'([\d.]+)(px)?', v)
    if m:
        f = float(m.group(1))
        return ('%d' % f) if f == int(f) else str(f)
    return v


# ------------------------------------------------------------------ validation
# Only properties where a winning declaration and the rendered value are the same thing: no shorthand to
# re-parse, no inheritance to resolve, no layout blockification. Everything else is compared nowhere, so a
# match here means the model agrees with the browser on the properties that decide the look.
VALIDATE = ['background-color', 'color', 'border-top-width', 'border-top-style', 'border-top-color',
            'border-bottom-color', 'border-bottom-width', 'border-bottom-style', 'border-top-left-radius',
            'padding-top', 'padding-left', 'font-size', 'font-weight', 'min-height', 'min-width',
            'flex-grow', 'flex-shrink', 'text-align', 'box-shadow', 'opacity', 'align-items',
            'justify-content', 'backdrop-filter', 'transform', 'text-transform', 'text-shadow', 'cursor']
checked = matched = 0
mismatches = []
for state in STATES:
    for ei in range(len(LABELS)):
        observed = OBS[state][ei]
        for prop in VALIDATE:
            w = winner(ei, state, prop, None)
            if w is None:
                continue
            _key, ridx, decl = w
            if prop in rule_by_id[ridx]['from_shorthand']:
                continue
            if 'var(' in decl[1] and norm(decl[1]) == decl[1].strip().lower():
                continue
            if decl[1].strip().lower() in ('inherit', 'currentcolor', 'normal', 'auto', 'none'):
                continue
            want, got = norm(decl[1]), norm(observed.get(prop, ''))
            if prop == 'display' and want == 'inline-flex' and got == 'flex':
                want = 'flex'
            if want == '' or got == '':
                continue
            checked += 1
            if want == got:
                matched += 1
            else:
                mismatches.append((state, LABELS[ei], prop, decl[1], observed.get(prop, ''), ridx))

rate = matched / checked if checked else 0
print('validation: %d of %d rendered values reproduced by the model (%.1f%%) over %d chips x %d states'
      % (matched, checked, 100 * rate, len(LABELS), len(STATES)))
for m in mismatches[:10]:
    print('  mismatch: %-9s %-14s %-24s declared %-26s rendered %-26s (rule %d)' % m)
if rate < 0.97:
    print('REFUSING: the model does not reproduce the page, so a verdict on a rule would not be evidence.')
    sys.exit(3)

# ------------------------------------------------------------------ verdicts
wins = {}
for r in rules:
    got = {}
    for state in STATES:
        for ei in range(len(LABELS)):
            if r.get('inline_for') is not None:
                continue
            for prop, _v, _i in r['decls']:
                for pseudo in CONTEXTS:
                    w = winner(ei, state, prop, pseudo)
                    if w and w[1] == r['i']:
                        key = prop + ('' if pseudo is None else '::' + pseudo)
                        got.setdefault(key, set()).add(state)
    wins[r['i']] = got

dead = [r for r in rules if not wins[r['i']] and r.get('inline_for') is None]
print()
print('%-3s %-12s %-52s %s' % ('#', 'sheet', 'selector', 'verdict'))
for r in rules:
    if r.get('inline_for') is not None:
        continue
    got = wins[r['i']]
    shown = ', '.join(sorted(got)[:3])
    print('%-3d %-12s %-52s %s' % (r['i'], r['sheet'], r['sel'][:52],
                                   'DEAD' if not got else 'wins %d: %s%s' % (len(got), shown, ' ...' if len(got) > 3 else '')))

# scope: a rule that is dead but only ever matched #cxtools chips is safe to delete; a rule that also
# matches a chip elsewhere on the page is not, even when it changes nothing there today.
print()
for r in dead:
    others = []
    for i in range(len(LABELS)):
        if any(el['id'] == 'cxtools' for el in CHAIN[i]):
            continue
        if any(matches(p, chain_for(i, 'normal'), None, None) for p, _s in r['parsed']):
            others.append(LABELS[i])
    print('DEAD %-3d %-12s %-50s other chips it reaches: %s' % (r['i'], r['sheet'], r['sel'][:50], others[:6] or 'none'))

json.dump({'validation': {'checked': checked, 'matched': matched, 'rate': rate},
           'dead': [{'i': r['i'], 'sheet': r['sheet'], 'sel': r['sel'], 'media': r['media'],
                     'css': '; '.join('%s: %s%s' % (p, v, ' !important' if i else '') for p, v, i in r['decls'])}
                    for r in dead],
           'live': {r['i']: {k: sorted(v) for k, v in wins[r['i']].items()} for r in rules if wins[r['i']]}},
          open(os.environ.get('OUT', '/tmp/solved3.json'), 'w'), indent=1)
