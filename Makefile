.PHONY: help build frontend backend test vet run clean docker version

VERSION ?= $(shell git describe --dirty --always --tags --abbrev=7 2>/dev/null || echo "dev")
LDFLAGS := -s -w -X main.Version=$(VERSION)

help:
	@echo "MealCraft commands:"
	@echo "  make build     - Build frontend and single Go binary"
	@echo "  make frontend  - Build web frontend into internal/static/dist"
	@echo "  make backend   - Build Go binary only"
	@echo "  make test      - Run Go unit & integration tests"
	@echo "  make run       - Build and run locally on :8090"
	@echo "  make docker    - Build local Docker image"
	@echo "  make clean     - Remove build artifacts"

version:
	@echo "Version: $(VERSION)"

frontend:
	cd web && npm ci && npm run build

backend:
	CGO_ENABLED=0 go build -trimpath -ldflags "$(LDFLAGS)" -o mealcraft .

build: frontend backend

test:
	go test -race -cover ./...

vet:
	go vet ./...

run: build
	./mealcraft serve --http=:8090 --data=./data

docker:
	docker build --build-arg VERSION=$(VERSION) -t mealcraft:$(VERSION) .

clean:
	rm -f mealcraft
	rm -rf internal/static/dist/*
	touch internal/static/dist/.gitkeep
