.PHONY: up down test lint eval smoke get-model model dev-api dev-web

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

get-model:     ## Download the trained classifier of Shield
	python3 scripts/get_model.py

model:         ## Build the data, train Shield's classifier, export it and run the benchmark (see ml/README.md)
	cd ml && .venv/bin/python data.py && .venv/bin/python train.py && .venv/bin/python export.py && .venv/bin/python benchmark.py

dev-api:
	cd backend && .venv/bin/uvicorn app.main:app --reload

dev-web:
	cd frontend && npm run dev
