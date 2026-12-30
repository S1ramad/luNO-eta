# Escribe src/source/curva.brs: X25519 con doce pedazos de 22 bits, para que cada multiplicación quepa exacta en un Double.
N=12; R="4194304#"
def mul(sq):
    o=[f"function {'fsq(a)' if sq else 'fmul(a, b)'} as object"]
    o.append("    "+" : ".join(f"a{i} = a[{i}]" for i in range(N)))
    if not sq: o.append("    "+" : ".join(f"b{i} = b[{i}]" for i in range(N)))
    for k in range(2*N-1):
        t=[]
        for i in range(N):
            j=k-i
            if 0<=j<N:
                if sq:
                    if i<j: t.append(f"a{i}*a{j}")
                else: t.append(f"a{i}*b{j}")
        if sq:
            e=("2#*("+"+".join(t)+")") if t else ""
            if k%2==0: e=(e+"+" if e else "")+f"a{k//2}*a{k//2}"
        else: e="+".join(t)
        if k==0: o.append(f"    t = {e} : c = Int(t / {R}) : r0 = t - c * {R}")
        else: o.append(f"    t = {e}+c : c = Int(t / {R}) : r{k} = t - c * {R}")
    o.append(f"    r{2*N-1} = c")
    o.append("    ' 2^264 = 19 * 2^9 en este campo")
    for i in range(N): o.append(f"    t = r{i}+9728#*r{i+N}{'+c' if i else ''} : c = Int(t / {R}) : r{i} = t - c * {R}")
    o.append(f"    t = r0+9728#*c : c = Int(t / {R}) : r0 = t - c * {R} : r1 = r1 + c")
    o.append("    return ["+", ".join(f"r{i}" for i in range(N))+"]"); o.append("end function"); return "\n".join(o)
body=f"""' Lo escribe herramientas/curva.py: no se edita a mano.
' La llave del código QR: el teléfono cierra el link con ella y solo esta tele lo puede abrir.
{mul(False)}
{mul(True)}
function fadd(a, b) as object
    return [{", ".join(f"a[{i}]+b[{i}]" for i in range(N))}]
end function
' Se le suma un múltiplo de p para que nunca quede negativo
function fsub(a, b) as object
    return [{", ".join(f"a[{i}]-b[{i}]+{k}" for i,k in enumerate(["8369152#"]+["8388606#"]*10+["8388606#"]))}]
end function
function curva(k as object, u as object) as object
    e = [] : for i = 0 to 31 : e.push(k[i]) : end for
    e[0] = e[0] and 248 : e[31] = (e[31] and 127) or 64
    x1 = desdeBytes(u) : x2 = uno() : z2 = cero() : x3 = x1 : z3 = uno() : antes = 0
    for t = 254 to 0 step -1
        s = Int(e[Int(t / 8)] / (2 ^ (t mod 8))) mod 2
        if s <> antes then
            w = x2 : x2 = x3 : x3 = w : w = z2 : z2 = z3 : z3 = w
        end if
        antes = s
        a = fadd(x2, z2) : a2 = fsq(a) : b = fsub(x2, z2) : bb = fsq(b) : ee = fsub(a2, bb)
        da = fmul(fsub(x3, z3), a) : cb = fmul(fadd(x3, z3), b)
        x3 = fsq(fadd(da, cb)) : z3 = fmul(x1, fsq(fsub(da, cb)))
        x2 = fmul(a2, bb) : z2 = fmul(ee, fadd(a2, fmul([121665#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#], ee)))
    end for
    if antes = 1 then
        x2 = x3 : z2 = z3
    end if
    return aBytes(fmul(x2, inverso(z2)))
end function
function cero() as object
    return [{", ".join(["0#"]*N)}]
end function
function uno() as object
    return [1#, {", ".join(["0#"]*(N-1))}]
end function
' z^(p-2)
function inverso(z) as object
    r = z
    for i = 253 to 0 step -1
        r = fsq(r)
        if i <> 2 and i <> 4 then r = fmul(r, z)
    end for
    return r
end function
function desdeBytes(b) as object
    r = [] : acc = 0# : peso = 1# : n = 0
    for i = 0 to 31
        v = b[i]
        if i = 31 then v = v and 127
        acc = acc + v * peso : peso = peso * 256# : n = n + 8
        while n >= 22
            c = Int(acc / {R}) : r.push(acc - c * {R}) : acc = c + 0# : n = n - 22 : peso = 2# ^ n
        end while
    end for
    while r.count() < {N} : r.push(acc) : acc = 0# : end while
    return r
end function
function aBytes(a) as object
    ' Tres vueltas de acarreo y luego se resta p si hace falta
    r = [] : for each x in a : r.push(x) : end for
    for v = 0 to 2
        c = 0#
        for i = 0 to 11
            t = r[i] + c : c = Int(t / {R}) + 0# : r[i] = t - c * {R}
        end for
        ' lo que pasa de 255 bits: el último pedazo solo debe tener 13
        q = Int(r[11] / 8192#) : r[11] = r[11] - q * 8192# : r[0] = r[0] + 19# * q + 9728# * c
    end for
    s = [] : c = 19#
    for i = 0 to 11
        t = r[i] + c : c = Int(t / {R}) + 0# : s.push(t - c * {R})
    end for
    if s[11] >= 8192# then
        s[11] = s[11] - 8192# : r = s
    end if
    o = CreateObject("roByteArray") : acc = 0# : n = 0 : i = 0
    while o.count() < 32
        while n < 8 and i < 12
            acc = acc + r[i] * (2# ^ n) : n = n + 22 : i = i + 1
        end while
        c = Int(acc / 256#) : o.push(Int(acc - c * 256#)) : acc = c + 0# : n = n - 8
    end while
    return o
end function
"""
open("src/source/curva.brs","w").write(body)
