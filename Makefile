.PHONY: up down test lint eval smoke dev-api dev-web

up:            ## Start the whole stack (API, worker, web, Postgres, Redis)
	@test -f .env || cp .env.example .env
	docker compose up -d --build

down:
	docker compose down

test:
	cd backend && .venv/bin/pytest -q

lint:
	cd backend && .venv/bin/ruff check . && .venv/bin/ruff format --check .
	cd frontend && npm run lint && npx tsc --noEmit

eval:          ## Measure the judge on the labelled regression set
	cd backend && .venv/bin/python eval/evaluate_judge.py

smoke:         ## End-to-end test against the running stack
	./scripts/smoke_test.sh

dev-api:
	cd backend && .venv/bin/uvicorn app.main:app --reload

dev-web:
	cd frontend && npm run dev
