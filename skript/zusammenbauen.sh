#!/bin/sh
# Code.gs entsteht aus den Rechenregeln der App und dem Google-Teil.
cd "$(dirname "$0")" && cat ../docs/logik.js server.gs > Code.gs
