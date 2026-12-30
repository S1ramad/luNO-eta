`cuadro.c` convierte un cuadro completo de H.264 o HEVC en una imagen chica para la vista previa. Usa FFmpeg 7.1 (LGPL 2.1, https://ffmpeg.org), sin cambios.
Para armarlo otra vez: emsdk, `emconfigure configure --target-os=none --arch=x86_32 --disable-asm --disable-everything --disable-pthreads --enable-decoder=h264,hevc`, y
`emcc -O3 cuadro.c libavcodec.a libavutil.a -o cuadro.js -sMODULARIZE=1 -sEXPORT_NAME=Cuadro -sENVIRONMENT=worker,node -sMIN_CHROME_VERSION=85 -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sEXPORTED_RUNTIME_METHODS=HEAPU8 -sFILESYSTEM=0 --no-entry`.

`Web/herramientas/sonido.c` pasa a estéreo el audio Dolby, DTS y TrueHD para los navegadores que no lo traen (Chrome, Firefox, Edge). Mismo FFmpeg y misma configuración, con `--enable-decoder=ac3,eac3,dca,truehd,mlp`, y
`emcc -O3 sonido.c libavcodec.a libavutil.a -o sonido.js -sMODULARIZE=1 -sEXPORT_NAME=Sonido -sENVIRONMENT=web,node -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=33554432 -sSTACK_SIZE=1048576 -sEXPORTED_RUNTIME_METHODS=HEAPU8 -sFILESYSTEM=0 --no-entry`.
