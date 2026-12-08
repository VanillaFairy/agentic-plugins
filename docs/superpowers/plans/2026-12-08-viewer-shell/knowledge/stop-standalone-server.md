# Stop a hand-started standalone server by port
```bash
netstat -ano | grep ":<port> " | grep LISTENING   # PID in last column
taskkill //PID <pid> //F
```
Backgrounding `node server/serve.ts` in a subshell gives the subshell's PID, not node's, so `kill $!` leaves the server running. `pkill -f` is refused by the auto-mode classifier.
