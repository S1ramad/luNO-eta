"""Inspect the shipped archive without relying on the BrighterScript staging tree."""
import posixpath
import re
import struct
import sys
import xml.etree.ElementTree as ET
import zipfile

mode, archive = sys.argv[1:]
errors = []


def check(ok, message):
    if not ok:
        errors.append(message)


def code(text):
    # Remove strings and comments, preserving line numbers and statement separators.
    return "\n".join(re.sub(r'"(?:""|[^"\n])*"|\x27.*$|^\s*rem\b.*$', " ", line,
                            flags=re.I) for line in text.splitlines())


def symbols(text):
    return re.findall(r"(?im)^\s*(?:function|sub)\s+([a-z_]\w*)\s*\(", code(text))


with zipfile.ZipFile(archive) as z:
    names = z.namelist()
    files = set(names)
    contents = {n: z.read(n) for n in names if not n.endswith("/")}
    texts = {n: b.decode("utf-8") for n, b in contents.items()
             if n.endswith((".brs", ".xml")) or n == "manifest"}

    def resolve(uri, parent):
        if uri.startswith("pkg:/"):
            return uri[5:]
        if ":" in uri:
            return None
        return posixpath.normpath(posixpath.join(posixpath.dirname(parent), uri))

    def reference(uri, parent):
        path = resolve(uri, parent)
        if path is not None:
            if path.endswith("/"):
                check(any(f.startswith(path) for f in files), f"{parent}: missing directory {path}")
            else:
                check(path in files, f"{parent}: missing exact path {path}")

    if mode == "zip":
        check(len(names) == len(files), "Duplicate ZIP entries")
        check(len({n.lower() for n in names}) == len(names), "Case-folded path collision")
        for n in names:
            check(not n.startswith("/") and "\\" not in n and ".." not in n.split("/"),
                  f"Unsafe ZIP path {n}")
        for n, t in texts.items():
            check(not t.startswith("\ufeff"), f"{n}: UTF-8 BOM")
            if n == "manifest":
                check("\r" not in t, "Manifest must use LF")
            # Ignore constructed paths whose suffix is supplied by BrightScript.
            for match in re.finditer(r'"(pkg:/[^"\n]+)"', t):
                if not t[match.end():].lstrip().startswith("+"):
                    reference(match.group(1), n)
        for n in ("source/main.brs", "source/bslib.brs"):
            check(n in files, f"Missing {n}")
        manifest = dict(line.split("=", 1) for line in texts["manifest"].splitlines()
                        if line and not line.startswith("#") and "=" in line)
        for key in ("major_version", "minor_version", "build_version"):
            check(bool(re.fullmatch(r"[0-9]+", manifest.get(key, ""))), f"Invalid {key}")
        check(manifest.get("rsg_version") == "1.2", "Invalid rsg_version")
        check(manifest.get("ui_resolutions") == "fhd", "Invalid ui_resolutions")
        dimensions = {"mm_icon_focus_fhd": (540, 405), "mm_icon_focus_hd": (290, 218),
                      "splash_screen_fhd": (1920, 1080), "splash_screen_hd": (1280, 720)}
        for key, size in dimensions.items():
            uri = manifest.get(key, "")
            reference(uri, "manifest")
            b = contents.get(uri.removeprefix("pkg:/"), b"")
            check(b.startswith(b"\x89PNG\r\n\x1a\n") and len(b) >= 24,
                  f"{key}: expected PNG")
            if len(b) >= 24:
                check(struct.unpack(">II", b[16:24]) == size, f"{key}: expected {size}")

    if mode == "scene":
        builtins_functions = set("createobject formatjson parsejson type instr int left len mid ucase lcase val str stri chr asc abs cos sin sqr rnd fix floor cint cdbl csng getglobalaa wait".split())
        syntax = set("and or not if then else elseif for each while return function sub print to step in".split())
        components = {}
        for n, t in texts.items():
            if not n.endswith(".xml"):
                continue
            root = ET.fromstring(t)
            check(root.tag == "component" and bool(root.get("name")) and bool(root.get("extends")),
                  f"{n}: invalid component")
            name = root.get("name", "")
            check(name.lower() not in components, f"{n}: duplicate component")
            components[name.lower()] = (n, root)
        builtins = {"Scene", "Group", "Task", "ContentNode", "Rectangle", "Label", "Poster",
                    "Font", "Video", "Timer", "Animation", "FloatFieldInterpolator",
                    "Vector2DFieldInterpolator", "RowList", "MarkupGrid", "DynamicMiniKeyboard",
                    "BusySpinner", "StandardKeyboardDialog"}
        types = set("string integer int float boolean bool assocarray array node time uri color "
                    "vector2d rect2d intarray floatarray stringarray boolarray nodearray assocarrayarray".split())
        declarations = {n: symbols(t) for n, t in texts.items() if n.endswith(".brs")}

        def scope(label, scripts):
            seen = {}
            for script in scripts:
                check(script in declarations, f"{label}: missing script {script}")
                for sym in declarations.get(script, []):
                    k = sym.lower()
                    check(k not in seen, f"{label}: duplicate {sym} in {script} and {seen.get(k)}")
                    seen[k] = script
            return seen

        source = [n for n in declarations if n.startswith("source/")]
        scope("global source", source)
        objects = set("rosgnode robytearray roregex roregistrysection rodatetime rodeviceinfo "
                      "rotimespan romessageport rofilesystem rohttpagent rourltransfer roevpdigest "
                      "rohmac rosgscreen".split())
        for n, t in texts.items():
            if not n.endswith(".brs"):
                continue
            c = code(t)
            check(not re.search(r"(?im)(?:^|:)\s*(?:let\s+)?m\s*=(?!=)|\bfor\s+(?:each\s+)?m\s*(?:=|in\b)", c),
                  f"{n}: assignment to special m")
            check(not re.search(r"(?im)^\s*(?:import|namespace|end namespace)\b", c),
                  f"{n}: untranspiled syntax")
            check(not re.search(r"\?\?|\?\.|\?\[", c), f"{n}: untranspiled operator")
            for obj in re.findall(r'(?i)CreateObject\s*\(\s*"([^"]+)"', t):
                check(obj.lower() in objects, f"{n}: unreviewed CreateObject class {obj}")
            check(not re.search(r"(?im)^\s*(?:function|sub)\s+\w+\s*\([^\n]*\bm\s+as\b", c),
                  f"{n}: parameter shadows m")
            for fn in re.finditer(r"(?ims)^\s*(?:function|sub)\s+(\w+)\s*\(([^\n]*)\).*?^\s*end\s+(?:function|sub)\b", c):
                args = {x.lower() for x in re.findall(r"\b(\w+)\s+as\s+\w+", fn.group(2), re.I)}
                for index in re.findall(r"(?i)\bfor\s+each\s+(\w+)", fn.group(0)):
                    check(index.lower() not in args and not re.search(
                        r"(?i)\bfor\s+each\s+" + re.escape(index) + r"[$%!#&]", fn.group(0)),
                        f"{n}: typed for-each index {index} in {fn.group(1)}")
            check(not re.search(r"(?i)(?:[,{])\s*(?:type|function|sub|if|then|else|return|for|while|and|or|not|invalid|true|false|print|run|step|to)\s*:", c),
                  f"{n}: unquoted reserved AA key")
            if "__bslib" in c or "bslib" in c.lower():
                check("source/bslib.brs" in files, f"{n}: missing bslib")
        main = code(texts.get("source/main.brs", ""))
        check(bool(re.search(r"(?i)sub\s+main\s*\(", main)), "Missing Main entry point")
        check(bool(re.search(r'(?i)createScene\s*\(\s*"Escena"\s*\)', texts.get("source/main.brs", ""))),
              "Missing Escena creation")

        for name, (n, root) in components.items():
            declared_names = {r.get("name") for _, r in components.values()}
            parent = root.get("extends")
            if parent and parent.lower() in components:
                check(parent in declared_names, f"{n}: incorrectly cased parent {parent}")
            chain, visited = [], set()
            current = name
            while current in components and current not in visited:
                visited.add(current)
                cn, cr = components[current]
                chain.append((cn, cr))
                current = cr.get("extends", "").lower()
            check(current not in visited, f"{n}: inheritance cycle")
            base = chain[-1][1].get("extends", "")
            check(base in builtins, f"{n}: unknown or incorrectly cased base {base}")
            scripts = []
            for cn, cr in reversed(chain):
                for script in cr.findall("script"):
                    uri = script.get("uri", "")
                    path = resolve(uri, cn)
                    check(script.get("type") == "text/brightscript" and path is not None,
                          f"{cn}: invalid script")
                    scripts.append(path)
            symbols_in_scope = scope(n, scripts)
            ids = set()
            for cn, cr in reversed(chain):
                for f in cr.findall("./interface/field"):
                    ident = f.get("id", "")
                    check(bool(ident) and ident.lower() not in ids, f"{cn}: duplicate/empty field {ident}")
                    ids.add(ident.lower())
                    check(f.get("type") in types, f"{cn}: invalid field type {f.get('type')}")
                    if f.get("onChange"):
                        check(f.get("onChange").lower() in symbols_in_scope,
                              f"{cn}: missing onChange {f.get('onChange')}")
                    if f.get("alias"):
                        target = f.get("alias").split(".")
                        child_ids = {el.get("id") for _, r in chain for el in r.findall(".//*")
                                     if el.tag != "field"}
                        check(len(target) == 2 and target[0] in child_ids, f"{cn}: invalid alias {target}")
                for fn in cr.findall("./interface/function"):
                    check(fn.get("name", "").lower() in symbols_in_scope,
                          f"{cn}: missing interface function {fn.get('name')}")
                for node in cr.findall("./children//*"):
                    check(node.tag in builtins or node.tag in {r.get("name") for _, r in components.values()},
                          f"{cn}: unknown node {node.tag}")
                    for attr, value in node.attrib.items():
                        if attr.lower().endswith("color"):
                            check(bool(re.fullmatch(r"0x[0-9a-fA-F]{8}", value)), f"{cn}: invalid color {value}")
                        if attr in ("translation", "scale", "scaleRotateCenter"):
                            check(bool(re.fullmatch(r"\[\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?\s*\]", value)),
                                  f"{cn}: invalid vector {attr}={value}")
                        if attr in ("width", "height"):
                            check(bool(re.fullmatch(r"\d+(?:\.\d+)?", value)), f"{cn}: invalid {attr}={value}")
            all_text = "\n".join(texts.get(s, "") for s in scripts)
            for ident in re.findall(r'(?i)\b(?:m\.top\.)?findNode\("([^"]+)"\)', all_text):
                check(any(el.get("id") == ident for _, r in chain for el in r.findall("./children//*")),
                      f"{n}: findNode missing {ident}")
            if base != "Task":
                # Check executable functions reachable from init and interface callbacks.
                bodies = {}
                for script in scripts:
                    c = code(texts.get(script, ""))
                    for match in re.finditer(r"(?ims)^\s*(?:function|sub)\s+(\w+)\s*\([^\n]*?\).*?^\s*end\s+(?:function|sub)\b", c):
                        bodies[match.group(1).lower()] = match.group(0)
                todo = ["init"] + [f.get("onChange").lower() for _, r in chain
                                   for f in r.findall("./interface/field") if f.get("onChange")]
                visited_fn = set()
                while todo:
                    fn = todo.pop()
                    if fn in visited_fn or fn not in bodies:
                        continue
                    visited_fn.add(fn)
                    body = bodies[fn]
                    # Inspect original body for object-name literals.
                    raw = texts[symbols_in_scope[fn]]
                    match = re.search(r"(?ims)^\s*(?:function|sub)\s+" + re.escape(fn) +
                                      r"\s*\([^\n]*?\).*?^\s*end\s+(?:function|sub)\b", raw)
                    rawbody = match.group(0) if match else ""
                    check(not re.search(r'(?i)CreateObject\s*\(\s*"(?:roUrlTransfer|roSocketAddress|roStreamSocket|roFileSystem|roMessagePort)"', rawbody),
                          f"{n}: render thread unsafe object in {fn}")
                    check(not re.search(r"(?i)\b(?:readAsciiFile|writeAsciiFile|parseJson|writeFile)\s*\(", body),
                          f"{n}: render thread I/O or JSON in {fn}")
                    check(not re.search(r"(?i)\bwait\s*\(", body), f"{n}: render thread wait in {fn}")
                    calls = {k.lower() for k in re.findall(r"(?<![.\w])([a-z_]\w*)\s*\(", body, re.I)}
                    for call in calls - symbols_in_scope.keys() - builtins_functions - syntax:
                        check(False, f"{n}: unresolved call {call} in {fn}")
                    todo.extend(calls & bodies.keys())
                    for callback in re.findall(r'(?i)observeField(?:Scoped)?\s*\(\s*"[^"]+"\s*,\s*"([^"]+)"', rawbody):
                        check(callback.lower() in symbols_in_scope, f"{n}: missing observer {callback}")
                        todo.append(callback.lower())

if errors:
    print("\n".join(errors), file=sys.stderr)
    sys.exit(1)
print(f"{mode}: verified {len(files)} archive entries")
