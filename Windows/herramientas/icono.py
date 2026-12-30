"""El ícono de Windows: la marca de Luneta con esquinas redondas. python3 herramientas/icono.py"""
import os
from PIL import Image, ImageDraw
h = os.path.dirname(os.path.abspath(__file__)); im = Image.open(h + "/../../Mac/Recursos/Marca.png").convert("RGBA").resize((1024, 1024), Image.LANCZOS)
m = Image.new("L", (1024, 1024)); ImageDraw.Draw(m).rounded_rectangle((20, 20, 1003, 1003), 225, fill=255); im.putalpha(m); im.resize((256, 256), Image.LANCZOS).save(h + "/../programa/luneta.ico", sizes=[(s, s) for s in (16, 20, 24, 32, 40, 48, 64, 128, 256)])
