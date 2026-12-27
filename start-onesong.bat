@echo off
title OneSong Music Player
start "" "http://localhost:8090"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 8090
