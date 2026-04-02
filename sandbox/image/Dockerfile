FROM python:3.12-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    PIP_NO_CACHE_DIR=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# System packages + Node.js 20 in a single layer
# iptables is required for workmux network policy enforcement
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        git \
        gnupg \
        iptables \
        jq \
        less \
        ripgrep \
        fd-find \
        zsh \
    && curl -fsSL https://deb.nodesource.com/setup_20.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*

# uv — Python package manager
RUN curl -LsSf https://astral.sh/uv/install.sh | sh \
    && mv /root/.local/bin/uv /usr/local/bin/uv \
    && mv /root/.local/bin/uvx /usr/local/bin/uvx

# Claude Code
RUN npm install -g @anthropic-ai/claude-code

# network-init.sh — workmux runs this as root to set up iptables + drop privileges
COPY network-init.sh /usr/local/bin/network-init.sh
RUN chmod +x /usr/local/bin/network-init.sh

# Non-root user (workmux drops to this via setpriv in network-init.sh)
RUN groupadd -g 1000 agent \
    && useradd -m -u 1000 -g agent -s /bin/zsh agent

WORKDIR /workspace
# NOTE: No USER directive. Workmux starts containers as root to run
# network-init.sh (iptables), then drops privileges via setpriv.
