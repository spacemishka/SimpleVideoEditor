const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

// Disable hardware acceleration to resolve GPU crashes on some Windows systems
app.disableHardwareAcceleration();

// Register IPC handlers to show native file pickers in Electron
ipcMain.handle('show-save-dialog', async (event, options) => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showSaveDialog(mainWindow, options);
  return result;
});

ipcMain.handle('show-open-dialog', async (event, options) => {
  if (!mainWindow) return { canceled: true };
  const result = await dialog.showOpenDialog(mainWindow, options);
  return result;
});

let mainWindow;
let pythonProcess = null;

// Determine if we are in development mode
const isDev = !app.isPackaged;

function startPythonBackend() {
  const pythonBin = process.platform === 'win32'
    ? path.join(__dirname, 'backend', '.venv', 'Scripts', 'python.exe')
    : path.join(__dirname, 'backend', '.venv', 'bin', 'python');

  const mainPy = path.join(__dirname, 'backend', 'main.py');

  console.log(`Starting Python backend: ${pythonBin} ${mainPy}`);
  
  pythonProcess = spawn(pythonBin, [mainPy], {
    cwd: path.join(__dirname, 'backend'),
    env: { ...process.env, PYTHONUNBUFFERED: '1' }
  });

  pythonProcess.stdout.on('data', (data) => {
    console.log(`[Python Stdout]: ${data}`);
  });

  pythonProcess.stderr.on('data', (data) => {
    console.error(`[Python Stderr]: ${data}`);
  });

  pythonProcess.on('close', (code) => {
    console.log(`Python process exited with code ${code}`);
  });
}

function createWindow() {
  console.log(`Creating window. isDev = ${isDev}`);
  
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 720,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false, // For simplicity in our MVP setup
    },
    titleBarStyle: 'default',
    backgroundColor: '#0f0f12', // Matches our index.css design
  });

  // Debugging listeners to route renderer console logs to terminal
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Electron Window Load Error]: Failed to load URL: ${validatedURL}`);
    console.error(`Error details: ${errorDescription} (code: ${errorCode})`);
  });

  mainWindow.webContents.on('dom-ready', () => {
    console.log('[Electron Window]: DOM is ready');
  });

  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    const levels = ['DEBUG', 'INFO', 'WARN', 'ERROR'];
    console.log(`[Renderer Console - ${levels[level] || 'LOG'}]: ${message} (at ${sourceId}:${line})`);
  });

  if (isDev) {
    console.log('Loading dev server URL: http://127.0.0.1:5173');
    mainWindow.loadURL('http://127.0.0.1:5173');
  } else {
    const filePath = path.join(__dirname, 'dist', 'index.html');
    console.log(`Loading production file: ${filePath}`);
    mainWindow.loadFile(filePath);
  }
  
  // Dev tools disabled — uncomment to re-enable during debugging:
  // if (isDev) mainWindow.webContents.openDevTools();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.on('ready', () => {
  startPythonBackend();
  // Give the python server a small moment to bind to its port
  setTimeout(createWindow, 1500);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('quit', () => {
  if (pythonProcess) {
    console.log('Terminating Python process...');
    pythonProcess.kill();
  }
});
