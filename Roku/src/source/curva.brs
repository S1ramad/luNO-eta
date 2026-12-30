' Lo escribe herramientas/curva.py: no se edita a mano.
' La llave del código QR: el teléfono cierra el link con ella y solo esta tele lo puede abrir.
function fmul(a, b) as object
    a0 = a[0] : a1 = a[1] : a2 = a[2] : a3 = a[3] : a4 = a[4] : a5 = a[5] : a6 = a[6] : a7 = a[7] : a8 = a[8] : a9 = a[9] : a10 = a[10] : a11 = a[11]
    b0 = b[0] : b1 = b[1] : b2 = b[2] : b3 = b[3] : b4 = b[4] : b5 = b[5] : b6 = b[6] : b7 = b[7] : b8 = b[8] : b9 = b[9] : b10 = b[10] : b11 = b[11]
    t = a0*b0 : c = Int(t / 4194304#) : r0 = t - c * 4194304#
    t = a0*b1+a1*b0+c : c = Int(t / 4194304#) : r1 = t - c * 4194304#
    t = a0*b2+a1*b1+a2*b0+c : c = Int(t / 4194304#) : r2 = t - c * 4194304#
    t = a0*b3+a1*b2+a2*b1+a3*b0+c : c = Int(t / 4194304#) : r3 = t - c * 4194304#
    t = a0*b4+a1*b3+a2*b2+a3*b1+a4*b0+c : c = Int(t / 4194304#) : r4 = t - c * 4194304#
    t = a0*b5+a1*b4+a2*b3+a3*b2+a4*b1+a5*b0+c : c = Int(t / 4194304#) : r5 = t - c * 4194304#
    t = a0*b6+a1*b5+a2*b4+a3*b3+a4*b2+a5*b1+a6*b0+c : c = Int(t / 4194304#) : r6 = t - c * 4194304#
    t = a0*b7+a1*b6+a2*b5+a3*b4+a4*b3+a5*b2+a6*b1+a7*b0+c : c = Int(t / 4194304#) : r7 = t - c * 4194304#
    t = a0*b8+a1*b7+a2*b6+a3*b5+a4*b4+a5*b3+a6*b2+a7*b1+a8*b0+c : c = Int(t / 4194304#) : r8 = t - c * 4194304#
    t = a0*b9+a1*b8+a2*b7+a3*b6+a4*b5+a5*b4+a6*b3+a7*b2+a8*b1+a9*b0+c : c = Int(t / 4194304#) : r9 = t - c * 4194304#
    t = a0*b10+a1*b9+a2*b8+a3*b7+a4*b6+a5*b5+a6*b4+a7*b3+a8*b2+a9*b1+a10*b0+c : c = Int(t / 4194304#) : r10 = t - c * 4194304#
    t = a0*b11+a1*b10+a2*b9+a3*b8+a4*b7+a5*b6+a6*b5+a7*b4+a8*b3+a9*b2+a10*b1+a11*b0+c : c = Int(t / 4194304#) : r11 = t - c * 4194304#
    t = a1*b11+a2*b10+a3*b9+a4*b8+a5*b7+a6*b6+a7*b5+a8*b4+a9*b3+a10*b2+a11*b1+c : c = Int(t / 4194304#) : r12 = t - c * 4194304#
    t = a2*b11+a3*b10+a4*b9+a5*b8+a6*b7+a7*b6+a8*b5+a9*b4+a10*b3+a11*b2+c : c = Int(t / 4194304#) : r13 = t - c * 4194304#
    t = a3*b11+a4*b10+a5*b9+a6*b8+a7*b7+a8*b6+a9*b5+a10*b4+a11*b3+c : c = Int(t / 4194304#) : r14 = t - c * 4194304#
    t = a4*b11+a5*b10+a6*b9+a7*b8+a8*b7+a9*b6+a10*b5+a11*b4+c : c = Int(t / 4194304#) : r15 = t - c * 4194304#
    t = a5*b11+a6*b10+a7*b9+a8*b8+a9*b7+a10*b6+a11*b5+c : c = Int(t / 4194304#) : r16 = t - c * 4194304#
    t = a6*b11+a7*b10+a8*b9+a9*b8+a10*b7+a11*b6+c : c = Int(t / 4194304#) : r17 = t - c * 4194304#
    t = a7*b11+a8*b10+a9*b9+a10*b8+a11*b7+c : c = Int(t / 4194304#) : r18 = t - c * 4194304#
    t = a8*b11+a9*b10+a10*b9+a11*b8+c : c = Int(t / 4194304#) : r19 = t - c * 4194304#
    t = a9*b11+a10*b10+a11*b9+c : c = Int(t / 4194304#) : r20 = t - c * 4194304#
    t = a10*b11+a11*b10+c : c = Int(t / 4194304#) : r21 = t - c * 4194304#
    t = a11*b11+c : c = Int(t / 4194304#) : r22 = t - c * 4194304#
    r23 = c
    ' 2^264 = 19 * 2^9 en este campo
    t = r0+9728#*r12 : c = Int(t / 4194304#) : r0 = t - c * 4194304#
    t = r1+9728#*r13+c : c = Int(t / 4194304#) : r1 = t - c * 4194304#
    t = r2+9728#*r14+c : c = Int(t / 4194304#) : r2 = t - c * 4194304#
    t = r3+9728#*r15+c : c = Int(t / 4194304#) : r3 = t - c * 4194304#
    t = r4+9728#*r16+c : c = Int(t / 4194304#) : r4 = t - c * 4194304#
    t = r5+9728#*r17+c : c = Int(t / 4194304#) : r5 = t - c * 4194304#
    t = r6+9728#*r18+c : c = Int(t / 4194304#) : r6 = t - c * 4194304#
    t = r7+9728#*r19+c : c = Int(t / 4194304#) : r7 = t - c * 4194304#
    t = r8+9728#*r20+c : c = Int(t / 4194304#) : r8 = t - c * 4194304#
    t = r9+9728#*r21+c : c = Int(t / 4194304#) : r9 = t - c * 4194304#
    t = r10+9728#*r22+c : c = Int(t / 4194304#) : r10 = t - c * 4194304#
    t = r11+9728#*r23+c : c = Int(t / 4194304#) : r11 = t - c * 4194304#
    t = r0+9728#*c : c = Int(t / 4194304#) : r0 = t - c * 4194304# : r1 = r1 + c
    return [r0, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11]
end function
function fsq(a) as object
    a0 = a[0] : a1 = a[1] : a2 = a[2] : a3 = a[3] : a4 = a[4] : a5 = a[5] : a6 = a[6] : a7 = a[7] : a8 = a[8] : a9 = a[9] : a10 = a[10] : a11 = a[11]
    t = a0*a0 : c = Int(t / 4194304#) : r0 = t - c * 4194304#
    t = 2#*(a0*a1)+c : c = Int(t / 4194304#) : r1 = t - c * 4194304#
    t = 2#*(a0*a2)+a1*a1+c : c = Int(t / 4194304#) : r2 = t - c * 4194304#
    t = 2#*(a0*a3+a1*a2)+c : c = Int(t / 4194304#) : r3 = t - c * 4194304#
    t = 2#*(a0*a4+a1*a3)+a2*a2+c : c = Int(t / 4194304#) : r4 = t - c * 4194304#
    t = 2#*(a0*a5+a1*a4+a2*a3)+c : c = Int(t / 4194304#) : r5 = t - c * 4194304#
    t = 2#*(a0*a6+a1*a5+a2*a4)+a3*a3+c : c = Int(t / 4194304#) : r6 = t - c * 4194304#
    t = 2#*(a0*a7+a1*a6+a2*a5+a3*a4)+c : c = Int(t / 4194304#) : r7 = t - c * 4194304#
    t = 2#*(a0*a8+a1*a7+a2*a6+a3*a5)+a4*a4+c : c = Int(t / 4194304#) : r8 = t - c * 4194304#
    t = 2#*(a0*a9+a1*a8+a2*a7+a3*a6+a4*a5)+c : c = Int(t / 4194304#) : r9 = t - c * 4194304#
    t = 2#*(a0*a10+a1*a9+a2*a8+a3*a7+a4*a6)+a5*a5+c : c = Int(t / 4194304#) : r10 = t - c * 4194304#
    t = 2#*(a0*a11+a1*a10+a2*a9+a3*a8+a4*a7+a5*a6)+c : c = Int(t / 4194304#) : r11 = t - c * 4194304#
    t = 2#*(a1*a11+a2*a10+a3*a9+a4*a8+a5*a7)+a6*a6+c : c = Int(t / 4194304#) : r12 = t - c * 4194304#
    t = 2#*(a2*a11+a3*a10+a4*a9+a5*a8+a6*a7)+c : c = Int(t / 4194304#) : r13 = t - c * 4194304#
    t = 2#*(a3*a11+a4*a10+a5*a9+a6*a8)+a7*a7+c : c = Int(t / 4194304#) : r14 = t - c * 4194304#
    t = 2#*(a4*a11+a5*a10+a6*a9+a7*a8)+c : c = Int(t / 4194304#) : r15 = t - c * 4194304#
    t = 2#*(a5*a11+a6*a10+a7*a9)+a8*a8+c : c = Int(t / 4194304#) : r16 = t - c * 4194304#
    t = 2#*(a6*a11+a7*a10+a8*a9)+c : c = Int(t / 4194304#) : r17 = t - c * 4194304#
    t = 2#*(a7*a11+a8*a10)+a9*a9+c : c = Int(t / 4194304#) : r18 = t - c * 4194304#
    t = 2#*(a8*a11+a9*a10)+c : c = Int(t / 4194304#) : r19 = t - c * 4194304#
    t = 2#*(a9*a11)+a10*a10+c : c = Int(t / 4194304#) : r20 = t - c * 4194304#
    t = 2#*(a10*a11)+c : c = Int(t / 4194304#) : r21 = t - c * 4194304#
    t = a11*a11+c : c = Int(t / 4194304#) : r22 = t - c * 4194304#
    r23 = c
    ' 2^264 = 19 * 2^9 en este campo
    t = r0+9728#*r12 : c = Int(t / 4194304#) : r0 = t - c * 4194304#
    t = r1+9728#*r13+c : c = Int(t / 4194304#) : r1 = t - c * 4194304#
    t = r2+9728#*r14+c : c = Int(t / 4194304#) : r2 = t - c * 4194304#
    t = r3+9728#*r15+c : c = Int(t / 4194304#) : r3 = t - c * 4194304#
    t = r4+9728#*r16+c : c = Int(t / 4194304#) : r4 = t - c * 4194304#
    t = r5+9728#*r17+c : c = Int(t / 4194304#) : r5 = t - c * 4194304#
    t = r6+9728#*r18+c : c = Int(t / 4194304#) : r6 = t - c * 4194304#
    t = r7+9728#*r19+c : c = Int(t / 4194304#) : r7 = t - c * 4194304#
    t = r8+9728#*r20+c : c = Int(t / 4194304#) : r8 = t - c * 4194304#
    t = r9+9728#*r21+c : c = Int(t / 4194304#) : r9 = t - c * 4194304#
    t = r10+9728#*r22+c : c = Int(t / 4194304#) : r10 = t - c * 4194304#
    t = r11+9728#*r23+c : c = Int(t / 4194304#) : r11 = t - c * 4194304#
    t = r0+9728#*c : c = Int(t / 4194304#) : r0 = t - c * 4194304# : r1 = r1 + c
    return [r0, r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11]
end function
function fadd(a, b) as object
    return [a[0]+b[0], a[1]+b[1], a[2]+b[2], a[3]+b[3], a[4]+b[4], a[5]+b[5], a[6]+b[6], a[7]+b[7], a[8]+b[8], a[9]+b[9], a[10]+b[10], a[11]+b[11]]
end function
' Se le suma un múltiplo de p para que nunca quede negativo
function fsub(a, b) as object
    return [a[0]-b[0]+8369152#, a[1]-b[1]+8388606#, a[2]-b[2]+8388606#, a[3]-b[3]+8388606#, a[4]-b[4]+8388606#, a[5]-b[5]+8388606#, a[6]-b[6]+8388606#, a[7]-b[7]+8388606#, a[8]-b[8]+8388606#, a[9]-b[9]+8388606#, a[10]-b[10]+8388606#, a[11]-b[11]+8388606#]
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
    return [0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#]
end function
function uno() as object
    return [1#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#, 0#]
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
            c = Int(acc / 4194304#) : r.push(acc - c * 4194304#) : acc = c + 0# : n = n - 22 : peso = 2# ^ n
        end while
    end for
    while r.count() < 12 : r.push(acc) : acc = 0# : end while
    return r
end function
function aBytes(a) as object
    ' Tres vueltas de acarreo y luego se resta p si hace falta
    r = [] : for each x in a : r.push(x) : end for
    for v = 0 to 2
        c = 0#
        for i = 0 to 11
            t = r[i] + c : c = Int(t / 4194304#) + 0# : r[i] = t - c * 4194304#
        end for
        ' lo que pasa de 255 bits: el último pedazo solo debe tener 13
        q = Int(r[11] / 8192#) : r[11] = r[11] - q * 8192# : r[0] = r[0] + 19# * q + 9728# * c
    end for
    s = [] : c = 19#
    for i = 0 to 11
        t = r[i] + c : c = Int(t / 4194304#) + 0# : s.push(t - c * 4194304#)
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
