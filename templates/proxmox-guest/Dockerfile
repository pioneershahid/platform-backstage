# Add to the final stage of packages/backend/Dockerfile (before the final USER node).
# The Proxmox scaffolder action shells out to OpenTofu, so the binary must be in the image.

USER root
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
 && curl --proto '=https' --tlsv1.2 -fsSL https://get.opentofu.org/install-opentofu.sh -o /tmp/install-opentofu.sh \
 && chmod +x /tmp/install-opentofu.sh \
 && /tmp/install-opentofu.sh --install-method deb \
 && rm -f /tmp/install-opentofu.sh \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /var/lib/backstage/proxmox \
 && chown -R node:node /var/lib/backstage
USER node

# Mount a persistent volume at /var/lib/backstage/proxmox (OpenTofu state lives there).
