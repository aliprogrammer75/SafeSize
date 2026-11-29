FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod main.go main_test.go ./
RUN go test ./... && go vet ./... && CGO_ENABLED=0 go build -trimpath -o /safesize .
FROM alpine:3.23
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 safesize
COPY --from=build /safesize /usr/local/bin/safesize
USER safesize
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/safesize"]
