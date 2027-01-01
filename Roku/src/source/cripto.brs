' Abre el link que manda el teléfono: HKDF con SHA-256 y ChaCha20-Poly1305.
function azar() as object
    ' Roku no da números al azar para llaves; se mezclan varios identificadores al azar del sistema
    d = CreateObject("roEVPDigest") : d.setup("sha256") : b = CreateObject("roByteArray") : i = CreateObject("roDeviceInfo")
    for n = 0 to 3 : b.fromAsciiString(i.getRandomUUID()) : d.update(b) : end for
    return hexa(d.final())
end function
function hexa(s as string) as object
    b = CreateObject("roByteArray") : b.fromHexString(s) : return b
end function
function letras(s as string) as object
    b = CreateObject("roByteArray") : b.fromAsciiString(s) : return b
end function
' 43 letras al azar, como en los otros aparatos
function clave() as string
    b = azar() : c = azar() : for i = 0 to 10 : b.push(c[i]) : end for
    todas = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_" : s = ""
    for i = 0 to 42 : s = s + mid(todas, (b[i] and 63) + 1, 1) : end for
    return s
end function
function base64url(b as object) as string
    s = b.toBase64String() : r = ""
    for i = 1 to len(s)
        c = mid(s, i, 1)
        if c = "+" then
            c = "-"
        else if c = "/" then
            c = "_"
        else if c = "=" then
            c = ""
        end if
        r = r + c
    end for
    return r
end function
function hmac(llave as object, texto as object) as object
    h = CreateObject("roHMAC") : h.setup("sha256", llave) : return h.process(texto)
end function
function billete() as object
    k = azar() : base = CreateObject("roByteArray") : base.push(9) : for i = 1 to 31 : base.push(0) : end for
    t = { codigo: clave(), secreto: clave(), llave: k, publica: curva(k, base) }
    t.url = "luneta://tv?c=" + t.codigo + "&k=" + base64url(t.publica) : return t
end function
' El link viaja cerrado con la llave del QR: 32 de llave pública, 12 de número, el texto y 16 de sello. "" si no abre.
function abrirCaja(t as object, cerrada_ as string) as string
    d = CreateObject("roByteArray") : d.fromBase64String(cerrada_) : n = d.count()
    if n <= 60 then return ""
    otra = CreateObject("roByteArray") : for i = 0 to 31 : otra.push(d[i]) : end for
    prk = hmac(letras(t.codigo), curva(t.llave, otra)) : info = letras("luneta-link") : info.push(1) : llave = hmac(prk, info)
    nonce = [] : for i = 32 to 43 : nonce.push(d[i]) : end for
    cerrado = CreateObject("roByteArray") : for i = 44 to n - 17 : cerrado.push(d[i]) : end for
    ' El sello se revisa antes de creerle a lo que viene adentro
    unavez = bloque(llave, nonce, 0) : mensaje_ = CreateObject("roByteArray") : for each x in cerrado : mensaje_.push(x) : end for
    while mensaje_.count() mod 16 <> 0 : mensaje_.push(0) : end while
    for i = 0 to 7 : mensaje_.push(0) : end for
    l = cerrado.count() : for i = 0 to 7 : mensaje_.push(l mod 256) : l = l \ 256 : end for
    sello = poly(unavez, mensaje_) : mal = 0
    for i = 0 to 15
        if sello[i] <> d[n - 16 + i] then mal = mal + 1
    end for
    if mal > 0 then return ""
    o = CreateObject("roByteArray") : k = []
    for i = 0 to cerrado.count() - 1
        if i mod 64 = 0 then k = bloque(llave, nonce, i \ 64 + 1)
        o.push(oex(cerrado[i], k[i mod 64]))
    end for
    return o.toAsciiString()
end function
function oex(a as integer, b as integer) as integer
    return (a or b) - (a and b)
end function
' Los números de 32 bits se guardan en dos mitades de 16, para no depender del signo
function bloque(llave as object, nonce as object, cuenta as integer) as object
    e = [&h7865, &h6170, &h646e, &h3320, &h2d32, &h7962, &h6574, &h6b20]
    for i = 0 to 15 : e.push(llave[2 * i] + 256 * llave[2 * i + 1]) : end for
    e.push(cuenta) : e.push(0) : for i = 0 to 5 : e.push(nonce[2 * i] + 256 * nonce[2 * i + 1]) : end for
    s = [] : for each x in e : s.push(x) : end for
    for v = 1 to 10
        cuarto(s, 0, 8, 16, 24) : cuarto(s, 2, 10, 18, 26) : cuarto(s, 4, 12, 20, 28) : cuarto(s, 6, 14, 22, 30)
        cuarto(s, 0, 10, 20, 30) : cuarto(s, 2, 12, 22, 24) : cuarto(s, 4, 14, 16, 26) : cuarto(s, 6, 8, 18, 28)
    end for
    o = []
    for i = 0 to 30 step 2
        l = s[i] + e[i] : h = (s[i + 1] + e[i + 1] + l \ 65536) and 65535 : l = l and 65535
        o.push(l and 255) : o.push(l \ 256) : o.push(h and 255) : o.push(h \ 256)
    end for
    return o
end function
sub cuarto(s as object, a as integer, b as integer, c as integer, d as integer)
    paso(s, a, b, d, 16) : paso(s, c, d, b, 12) : paso(s, a, b, d, 8) : paso(s, c, d, b, 7)
end sub
' x = x + y ; z = (z xor x) girado a la izquierda
sub paso(s as object, x as integer, y as integer, z as integer, g as integer)
    l = s[x] + s[y] : h = (s[x + 1] + s[y + 1] + l \ 65536) and 65535 : l = l and 65535 : s[x] = l : s[x + 1] = h
    zl = oex(s[z], l) : zh = oex(s[z + 1], h)
    if g = 16 then
        s[z] = zh : s[z + 1] = zl
    else
        p = 2 ^ g : q = 2 ^ (16 - g)
        s[z] = (Int(zl * p) and 65535) + Int(zh / q) : s[z + 1] = (Int(zh * p) and 65535) + Int(zl / q)
    end if
end sub
' Poly1305 con pedazos de 8 bits: es corto y solo se usa una vez
function poly(k as object, mensaje_ as object) as object
    r = [] : for i = 0 to 15 : r.push(k[i]) : end for
    for each i in [3, 7, 11, 15] : r[i] = r[i] and 15 : end for
    for each i in [4, 8, 12] : r[i] = r[i] and 252 : end for
    r.push(0) : h = [] : for i = 0 to 16 : h.push(0) : end for
    for b = 0 to mensaje_.count() - 1 step 16
        c = 0
        for i = 0 to 16
            v = 1
            if i < 16 then v = mensaje_[b + i]
            c = c + h[i] + v : h[i] = c and 255 : c = c \ 256
        end for
        x = []
        for i = 0 to 16
            t = 0
            for j = 0 to 16
                if j <= i then t = t + h[j] * r[i - j] else t = t + 320 * h[j] * r[i + 17 - j]
            end for
            x.push(t)
        end for
        c = 0 : for i = 0 to 15 : c = c + x[i] : h[i] = c and 255 : c = c \ 256 : end for
        c = c + x[16] : h[16] = c and 3 : c = 5 * (c \ 4)
        for i = 0 to 15 : c = c + h[i] : h[i] = c and 255 : c = c \ 256 : end for
        h[16] = h[16] + c
    end for
    ' h - p, si no queda negativo
    g = [] : c = 5 : for i = 0 to 16 : c = c + h[i] : g.push(c and 255) : c = c \ 256 : end for
    if g[16] >= 4 then h = g
    o = [] : c = 0 : for i = 0 to 15 : c = c + h[i] + k[16 + i] : o.push(c and 255) : c = c \ 256 : end for
    return o
end function
