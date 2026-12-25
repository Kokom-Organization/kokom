FROM nginx:1.30.9-alpine
ENV NGINX_ENVSUBST_OUTPUT_DIR=/etc/nginx \
    NGINX_ENVSUBST_FILTER=^GATEWAY_
COPY gateway/nginx.conf /etc/nginx/templates/nginx.conf.template
COPY gateway/15-configure-gateway.envsh /docker-entrypoint.d/15-configure-gateway.envsh
# Normalize Windows checkouts before the Linux shell sources the entrypoint.
RUN sed -i 's/\r$//' /docker-entrypoint.d/15-configure-gateway.envsh \
    && chmod +x /docker-entrypoint.d/15-configure-gateway.envsh
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/health || exit 1
STOPSIGNAL SIGQUIT
CMD ["nginx", "-g", "daemon off;"]
