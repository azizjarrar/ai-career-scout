// PM2 processes on the Azure VM: approval dashboard (:3100) and background worker.
module.exports = {
  apps: [
    {
      name: "applyjobs-web",
      script: "npm",
      args: "start -- -p 3100",
      env: { NODE_ENV: "production", PORT: "3100" },
    },
    {
      name: "applyjobs-worker",
      script: "npm",
      args: "run worker:start",
      env: { NODE_ENV: "production" },
    },
  ],
};
