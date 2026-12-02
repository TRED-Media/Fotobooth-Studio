@echo off
setlocal EnableExtensions
REM Dựng bộ cài Windows: web -> PyInstaller -> Inno Setup. Cần: Node 20+, Python 3.12, Inno Setup 6 (iscc).
cd /d "%~dp0.."
pushd web & call npm ci --no-audit --no-fund & if errorlevel 1 exit /b 1
call npm run build & if errorlevel 1 exit /b 1
popd
python -m pip install -q -r bridge\requirements.txt pyinstaller || exit /b 1
python -m PyInstaller packaging\fotobooth_bridge.spec --distpath dist --workpath build -y || exit /b 1
where iscc >nul 2>nul || ( echo Khong thay iscc ^(Inno Setup 6^). Cai: winget install JRSoftware.InnoSetup & exit /b 1 )
iscc packaging\installer.iss || exit /b 1
echo Xong: dist-installer\FotoboothStudio-Setup.exe
