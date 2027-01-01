"""Regenerate the small, synthetic JPEG-in-Matroska/MP4 aspect fixtures.

Requires Pillow only when regenerating. Tests use the checked-in files.
"""
from pathlib import Path
from io import BytesIO
import struct
from PIL import Image

OUT = Path(__file__).parent / "fixtures" / "aspect"
OUT.mkdir(parents=True, exist_ok=True)


def be(n, size):
    return n.to_bytes(size, "big")


def vint(n):
    for size in range(1, 9):
        if n < (1 << (7 * size)) - 1:
            return be(n | (1 << (7 * size)), size)
    raise ValueError(n)


def eb(ident, data):
    return be(ident, (ident.bit_length() + 7) // 8) + vint(len(data)) + data


def ui(ident, n):
    return eb(ident, be(n, max(1, (n.bit_length() + 7) // 8)))


def jpeg(w, h):
    out = BytesIO()
    Image.new("RGB", (w, h), (58, 99, 145)).save(out, "JPEG", quality=65)
    return out.getvalue()


def mkv(w, h, extra=()):
    header = eb(0x1A45DFA3, ui(0x4286, 1) + ui(0x42F7, 1) + ui(0x42F2, 4) +
                ui(0x42F3, 8) + eb(0x4282, b"matroska") + ui(0x4287, 4) + ui(0x4285, 2))
    info = eb(0x1549A966, ui(0x2AD7B1, 1000000) + eb(0x4D80, b"fixture") + eb(0x5741, b"fixture"))
    video = eb(0xE0, ui(0xB0, w) + ui(0xBA, h) + b"".join(ui(k, v) for k, v in extra))
    track = eb(0x1654AE6B, eb(0xAE, ui(0xD7, 1) + ui(0x73C5, 1) + ui(0x83, 1) +
                              eb(0x86, b"V_MJPEG") + video))
    cluster = eb(0x1F43B675, ui(0xE7, 0) + eb(0xA3, b"\x81\x00\x00\x80" + jpeg(w, h)))
    return header + eb(0x18538067, info + track + cluster)


def atom(tag, data):
    return be(len(data) + 8, 4) + tag + data


def full(tag, data, version=0, flags=0):
    return atom(tag, bytes([version]) + be(flags, 3) + data)


def mp4(w, h, pasp=None, tail=False):
    pack = lambda fmt, *args: struct.pack(">" + fmt, *args)
    frame = jpeg(w, h)
    ftyp = atom(b"ftyp", b"isom" + be(512, 4) + b"isomiso2mp41")
    matrix = pack("9I", 65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000)
    mvhd = full(b"mvhd", pack("4I", 0, 0, 1000, 1000) + pack("IH", 65536, 256) +
                bytes(10) + matrix + bytes(24) + be(2, 4))
    tkhd = full(b"tkhd", pack("5I", 0, 0, 1, 0, 1000) + bytes(8) + bytes(8) +
                matrix + pack("II", w << 16, h << 16), flags=3)
    mdhd = full(b"mdhd", pack("4IHH", 0, 0, 1000, 1000, 0x55C4, 0))
    hdlr = full(b"hdlr", bytes(4) + b"vide" + bytes(12) + b"Video\0")
    visual = bytes(6) + be(1, 2) + bytes(16) + pack("HHII", w, h, 0x480000, 0x480000)
    visual += bytes(4) + be(1, 2) + bytes(32) + be(24, 2) + b"\xff\xff"
    sample = atom(b"jpeg", visual + (atom(b"pasp", pack("II", *pasp)) if pasp else b""))
    stsd = full(b"stsd", be(1, 4) + sample)
    stts = full(b"stts", pack("III", 1, 1, 1000))
    stsc = full(b"stsc", pack("IIII", 1, 1, 1, 1))
    stsz = full(b"stsz", pack("II", len(frame), 1))
    dref = full(b"dref", be(1, 4) + full(b"url ", b"", flags=1))
    dinf = atom(b"dinf", dref)
    def moov(offset):
        stco = full(b"stco", pack("II", 1, offset))
        stbl = atom(b"stbl", stsd + stts + stsc + stsz + stco)
        minf = atom(b"minf", full(b"vmhd", bytes(8), flags=1) + dinf + stbl)
        return atom(b"moov", mvhd + atom(b"trak", tkhd + atom(b"mdia", mdhd + hdlr + minf)))
    if tail:
        # Free space makes the initial range insufficient even for a small JPEG.
        padding = atom(b"free", bytes(140000))
        return ftyp + atom(b"mdat", frame) + padding + moov(len(ftyp) + 8)
    movie = moov(0)
    movie = moov(len(ftyp) + len(movie) + 8)
    return ftyp + movie + atom(b"mdat", frame)


for name, w, h, extra in [
    ("scope4k", 3840, 1600, ()), ("scope1080", 1920, 804, ()),
    ("univisium", 3840, 1920, ()), ("wide", 1920, 1080, ()),
    ("classic", 1440, 1080, ()),
    ("anamorphic", 720, 480, ((0x54B0, 854), (0x54BA, 480))),
    ("darunit", 720, 480, ((0x54B0, 239), (0x54BA, 100), (0x54B2, 3))),
    ("cropped", 1920, 1080, ((0x54AA, 140), (0x54BB, 140))),
]:
    (OUT / (name + ".mkv")).write_bytes(mkv(w, h, extra))
for name, w, h, pasp, tail in [
    ("front", 1920, 800, (1, 1), False), ("pasp", 720, 480, (4, 3), False),
    ("tail", 1920, 804, None, True),
]:
    (OUT / (name + ".mp4")).write_bytes(mp4(w, h, pasp, tail))
