#!/bin/bash
# Arma Luneta para Roku: deja salida/app y salida/Luneta-Roku.zip
cd "$(dirname "$0")" && rm -rf salida && ${BSC:-npx bsc} --project bsconfig.json 2>&1 | grep -vE "Using config|Loading 0|arsing|alidating|ranspil|Copying|^$" ; [ -d salida/app ] || exit 1
cp -r app/* manifest salida/app/ && find salida/app -name "*.d.bs" -delete; (cd salida/app && zip -qrX9 ../Luneta-Roku.zip .) && ls -la salida/Luneta-Roku.zip
