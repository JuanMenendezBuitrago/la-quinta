# Acciones habituales de La Quinta. `make` (o `make help`) lista los objetivos.
#
# Variables que se pueden pasar en la línea de comandos:
#   S=api        servicio para logs/restart/sh (por defecto, todos o api)
#   F=archivo    copia de seguridad que restaurar (restore-local)
#   SI=1         no pedir confirmación (restore-local, prod-to-local)
#   FOTOS=1      prod-to-local: copiar también las fotos y vídeos subidos

SHELL := /bin/bash
.DEFAULT_GOAL := help

HOST    := laquinta-vps
DIR     := /opt/laquinta
DB      := laquinta
STAMP   := $(shell date +%Y%m%d-%H%M)
# Copia temporal de web/ para el typecheck: web/node_modules es de root (volumen de Docker)
WEB_TMP := /tmp/laquinta-typecheck-web

S ?=

.PHONY: help up down restart ps logs rebuild-api sh \
        typecheck typecheck-api typecheck-web test \
        seed recalc-stock import-recipes mongo \
        deploy prod-status prod-logs prod-health ssh \
        backup-prod backup-pull backup-local restore-local prod-to-local

help: ## Muestra esta ayuda
	@grep -hE '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | \
	  awk 'BEGIN {FS = ":.*## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

# --- Local (Docker) ---------------------------------------------------------

up: ## Levanta el entorno local (mongo, redis, api, web, nginx)
	docker compose up -d

down: ## Para el entorno local
	docker compose down

restart: ## Reinicia contenedores locales (S=servicio para uno solo)
	docker compose restart $(S)

ps: ## Estado de los contenedores locales
	docker compose ps

logs: ## Sigue los logs locales (S=servicio para uno solo)
	docker compose logs -f --tail=100 $(S)

rebuild-api: ## Reconstruye la API local (necesario tras cambiar la API)
	docker compose up -d --build api

sh: ## Abre una shell en un contenedor local (S=servicio, por defecto api)
	docker compose exec $(or $(S),api) sh

mongo: ## Abre mongosh contra la base local
	docker compose exec mongo mongosh $(DB)

# --- Comprobaciones ---------------------------------------------------------

test: ## Pruebas de la API (cobros, sellos, tareas…) con mongo y redis desechables
	@trap 'docker rm -fv laquinta-test-mongo laquinta-test-redis >/dev/null 2>&1' EXIT; \
	docker run -d --name laquinta-test-mongo --ulimit nofile=64000:64000 -p 127.0.0.1:27091:27017 mongo:7 >/dev/null && \
	docker run -d --name laquinta-test-redis -p 127.0.0.1:6391:6379 redis:7-alpine >/dev/null && \
	npm --prefix api test

typecheck: typecheck-api typecheck-web ## Typecheck de api y web (lo mismo que hace CI)

typecheck-api: ## Typecheck de la API
	cd api && npm run typecheck

typecheck-web: ## Typecheck de la web (en una copia temporal)
	rsync -a --delete --exclude node_modules --exclude .nuxt --exclude .output web/ $(WEB_TMP)/
	cd $(WEB_TMP) && npm ci --prefer-offline --no-audit --no-fund && npx nuxt typecheck

# --- Scripts de datos (en el contenedor local de la API) --------------------

seed: ## Crea el usuario de gestión y datos iniciales
	docker compose exec api node dist/scripts/seed.js

recalc-stock: ## Recalcula el stock a partir de los movimientos
	docker compose exec api node dist/scripts/recalc-stock.js

import-recipes: ## Carga insumos y recetas (solo crea lo que falta)
	docker compose exec api node dist/scripts/import-recipes.js

# --- Producción (VPS) -------------------------------------------------------

deploy: ## Despliega a mano al VPS (normalmente lo hace CI al hacer push a main)
	./deploy.sh

prod-status: ## Contenedores en producción
	ssh $(HOST) 'cd $(DIR) && sudo docker compose -p laquinta ps'

prod-logs: ## Sigue los logs de producción (S=servicio para uno solo)
	ssh -t $(HOST) 'cd $(DIR) && sudo docker compose -p laquinta logs -f --tail=100 $(S)'

prod-health: ## Comprueba /health de la API en producción
	ssh $(HOST) 'curl -fsS http://127.0.0.1:4000/health && echo'

ssh: ## Entra al VPS
	ssh $(HOST)

# --- Copias de seguridad (backups/, fuera de git) ---------------------------

backup-prod: ## Descarga una copia de la base de producción a backups/
	@mkdir -p backups
	ssh $(HOST) 'cd $(DIR) && sudo docker compose -p laquinta exec -T mongo mongodump --db $(DB) --archive --gzip' \
	  > backups/prod-$(STAMP).archive.gz
	@ls -lh backups/prod-$(STAMP).archive.gz

backup-pull: ## Trae a backups/vps/ las copias diarias del VPS (las de más de 60 días se borran aquí)
	@mkdir -p backups/vps
	rsync -a --rsync-path="sudo rsync" $(HOST):/var/backups/laquinta/ backups/vps/
	@find backups/vps -maxdepth 1 -type f -mtime +60 -delete
	@ls -t backups/vps | head -2

backup-local: ## Copia de la base local a backups/
	@mkdir -p backups
	docker compose exec -T mongo mongodump --db $(DB) --archive --gzip > backups/local-$(STAMP).archive.gz
	@ls -lh backups/local-$(STAMP).archive.gz

restore-local: ## Restaura F=backups/xxx.archive.gz en la base local (la reemplaza)
	@test -n "$(F)" || { echo "Falta F=backups/<archivo>.archive.gz"; exit 1; }
	@test -f "$(F)" || { echo "No existe $(F)"; exit 1; }
	@[ "$(SI)" = 1 ] || { read -p "Esto reemplaza la base local '$(DB)' con $(F). ¿Seguir? [s/N] " r && [ "$$r" = s ]; }
	$(MAKE) backup-local
	docker compose exec -T mongo mongorestore --drop --archive --gzip < $(F)

prod-to-local: ## Copia la base de producción a local sin SMTP ni Sheets reales (FOTOS=1: también las fotos)
	SI=$(SI) ./prod-to-local.sh $(if $(filter 1,$(FOTOS)),--fotos)
