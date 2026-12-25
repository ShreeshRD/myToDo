Demo website:

Note - Refreshing the page will reset the data.
https://shreeshrd.github.io/myToDo/

Project Details -
Front end and backend interact through a REST API.
Front end is a clone of a popular To Do list app. 
Backend developed with Spring Boot connecting to a local SQLite database (`todo.db`).

Installation notes - npm i
Run and build frontend with:
```
npm run dev
npm run build
```
Run and build backend with:
```
./mvnw spring-boot:run
./mvnw clean package
```
Set profile with - SPRING_PROFILES_ACTIVE=prod

Windows: run both dev servers with `dev.cmd` or `.\dev.ps1` (Ctrl+C stops both).

For production deployment, run `./update-prod.sh` on Linux. On Windows, deploy once with `update-prod.cmd`, then run `./install-prod-service.ps1` from an elevated PowerShell to register the `todo-backend` service. It uses WinSW for automatic startup and restart after failures. Subsequent deployments use `update-prod.cmd` from an elevated terminal. Check status with `Get-Service todo-backend` and find service logs in the sibling `todo-prod/service/logs` directory.

Pre-Requisites - 
Java Version 21
SQLite database file (`todo.db` in `backend-springboot/`)

