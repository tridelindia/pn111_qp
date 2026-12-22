FROM nginx:alpine

# Install curl for container health check
RUN apk add --no-cache curl

# Default backend port (overridden at runtime via BACKEND_PORT env var)
ENV BACKEND_PORT=3000

# Copy custom Nginx configuration template (envsubst replaces ${BACKEND_PORT} on startup)
COPY nginx.conf /etc/nginx/templates/default.conf.template

# Copy pre-built Angular bundle directly to Nginx root
COPY html /usr/share/nginx/html

# Expose HTTP port 80
EXPOSE 80

# Health check
HEALTHCHECK --interval=5s --timeout=5s --retries=10 --start-period=5s \
  CMD curl -f http://localhost:80/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
