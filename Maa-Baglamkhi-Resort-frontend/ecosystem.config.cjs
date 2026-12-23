module.exports = {
  apps: [
    {
      name: "resort-frontend",
      cwd: __dirname,

      script: process.execPath,
      args: [
        require("node:path").join(__dirname, "node_modules/vite/bin/vite.js"),
        "preview",
        "--host",
        "0.0.0.0",
        "--port",
        process.env.FRONTEND_PORT || "5173"
      ],

      interpreter: "none",
      exec_mode: "fork",
      windowsHide: true
    }
  ]
};