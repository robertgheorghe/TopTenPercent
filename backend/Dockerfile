FROM node:24.22.3-bookworm-slim AS frontend_build
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12.16-slim-bookworm
WORKDIR /app
COPY backend/requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY backend/manage.py .
COPY backend/toptenpercent ./toptenpercent
COPY fpl ./fpl
COPY --from=frontend_build /frontend/dist ./frontend/dist
