@echo off
rem One-time setup for BlipBlop's "Real sound" engine (Stable Audio Open Small, runs on this PC for free).
title BlipBlop - set up real sounds
cd /d "%~dp0audio-ai"

echo.
echo  BlipBlop real sounds - one-time setup
echo  ------------------------------------
echo  1. Installs the audio AI (about 1 GB, in the audio-ai folder).
echo  2. Logs you in to Hugging Face so the model can be downloaded.
echo.

if not exist ".venv\Scripts\python.exe" (
  echo Creating the Python environment...
  where uv >nul 2>nul && (uv venv --python 3.11 .venv) || (py -3.11 -m venv .venv)
)
if not exist ".venv\Scripts\python.exe" (
  echo.
  echo Could not create the Python environment. Install Python 3.11 from python.org
  echo or uv from https://docs.astral.sh/uv/ and run this file again.
  pause
  exit /b 1
)

echo Installing the audio AI (this takes a few minutes the first time)...
where uv >nul 2>nul
if %errorlevel%==0 (
  uv pip install --python .venv\Scripts\python.exe "torch==2.7.1+cpu" "torchaudio==2.7.1+cpu" "torchvision==0.22.1+cpu" --index-url https://download.pytorch.org/whl/cpu || goto :fail
  uv pip install --python .venv\Scripts\python.exe stable-audio-tools pytorch_lightning --override overrides.txt --extra-index-url https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match || goto :fail
) else (
  .venv\Scripts\python.exe -m pip install "torch==2.7.1+cpu" "torchaudio==2.7.1+cpu" "torchvision==0.22.1+cpu" --index-url https://download.pytorch.org/whl/cpu || goto :fail
  .venv\Scripts\python.exe -m pip install stable-audio-tools pytorch_lightning "pywavelets>=1.8" --extra-index-url https://download.pytorch.org/whl/cpu || goto :fail
)

echo.
echo  Now the Hugging Face login (free):
echo   a. Make an account at https://huggingface.co/join (skip if you have one).
echo   b. Open https://huggingface.co/stabilityai/stable-audio-open-small and accept the license.
echo   c. Below, pick "Log in with your browser" and press Enter, then approve it in the browser.
echo      The login is saved on this PC only.
echo.
start "" "https://huggingface.co/stabilityai/stable-audio-open-small"
.venv\Scripts\hf.exe auth login
.venv\Scripts\hf.exe auth whoami

echo.
echo Done. Restart BlipBlop and pick "Real sound" in the Describe a sound box.
pause
exit /b 0

:fail
echo.
echo Installing failed. Check the internet connection and run this file again.
pause
exit /b 1
