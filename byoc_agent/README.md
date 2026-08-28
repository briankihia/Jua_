# Kuzana Bring Your Own Cloud (BYOC) Runner Guide

The Kuzana BYOC Runner allows enterprise clients to maintain full custody and sovereignty over their documents, vector embeddings, and LLM inference inside their private AWS, Azure, GCP VPC, or on-premise infrastructure.

---

## How It Works

1. **Zero Inbound Ports**: The BYOC Runner establishes an **outbound-only** secure TLS WebSocket tunnel to your Kuzana SaaS Control Plane.
2. **Data Isolation**: Document indexing, vector searches, and LLM completions execute 100% inside your VPC. Raw documents never traverse to Kuzana SaaS.
3. **Seamless Experience**: Users continue interacting with your organization's custom Kuzana web console, while queries are routed privately to your local runner.

---

## 1-Minute Quickstart (Docker)

### Step 1: Obtain Your Workspace Agent Token
1. Log into your Kuzana Web Console as an **Admin**.
2. Navigate to **🛡️ Workspace Admin** › **🏢 Private Cloud (BYOC)**.
3. Switch Deployment Mode to **Private Cloud (BYOC Agent)**.
4. Click **Generate Agent Token** and copy your secret key (`kzn_byoc_...`).

### Step 2: Place Your Enterprise Documents
Create a folder named `private_docs` and place your `.pdf`, `.md`, or `.txt` company files inside:
```bash
mkdir -p private_docs data
cp /path/to/company/policies/*.md ./private_docs/
```

### Step 3: Run the Container
```bash
docker run -d \
  --name kuzana-byoc-agent \
  -e KUZANA_CONTROL_PLANE_URL="https://api.kuzana.io" \
  -e KUZANA_TENANT_TOKEN="kzn_byoc_YOUR_TOKEN_HERE" \
  -e LLM_PROVIDER="anthropic" \
  -e ANTHROPIC_API_KEY="sk-ant-api-key-here" \
  -v $(pwd)/private_docs:/app/private_docs \
  -v $(pwd)/data:/app/data \
  kuzana/byoc-agent:latest
```

---

## Deployment via Docker Compose

```yaml
version: "3.8"

services:
  kuzana-runner:
    image: kuzana/byoc-agent:latest
    container_name: kuzana-byoc-agent
    restart: unless-stopped
    environment:
      - KUZANA_CONTROL_PLANE_URL=https://api.kuzana.io
      - KUZANA_TENANT_TOKEN=${KUZANA_TENANT_TOKEN}
      - LLM_PROVIDER=anthropic
      - ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}
    volumes:
      - ./private_docs:/app/private_docs
      - ./data:/app/data
```

Start the service:
```bash
docker-compose up -d
```

---

## Enterprise AWS Fargate / Azure Container Instances

For automated IaC deployments:
* **AWS ECS / Fargate**: Mount an Amazon EFS or S3 volume to `/app/private_docs` and pass `KUZANA_TENANT_TOKEN` via AWS Secrets Manager.
* **Azure Container Apps**: Mount Azure Files to `/app/private_docs`.
* **Zero Security Group Inbound Rules Required**: Because the runner initiates outbound TLS to `api.kuzana.io:443`, your cloud security group requires only standard HTTPS egress (`0.0.0.0/0:443`).
