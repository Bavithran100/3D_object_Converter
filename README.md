# Triplex3D — AI Image & Text to 3D Studio

Full-stack AI 3D object generator built with **React + Tailwind + Three.js**, **FastAPI + MySQL**, **Groq Vision LLM**, **Microsoft TRELLIS (Hugging Face ZeroGPU)**, and **Trimesh**.

## Architecture Highlights
- **Authentication & RBAC (`user` / `admin`):**
  - Short-lived JWT **Access Token** stored strictly in **JavaScript memory** (`src/lib/api.js` + React Context).
  - Rotating **Refresh Token** stored in an **`HttpOnly` cookie** (`Path=/api/auth`) with SHA-256 hash tracking and reuse detection in MySQL (`refresh_tokens` table).
  - Axios interceptor queues concurrent `401` responses and performs a single silent refresh before retrying.
- **AI 3D Pipeline:**
  1. **OpenCV + `rembg`**: Extracts foreground object and centers/pads onto a 1024×1024 RGBA PNG.
  2. **Groq Vision LLM (`meta-llama/llama-4-scout-17b-16e-instruct`)**: Recognizes object name, category, description, tags, and estimates real-world dimensions in `cm`.
  3. **TRELLIS on Hugging Face ZeroGPU (`gradio_client`)**: Generates textured `.glb` meshes from single images, multi-view images (up to 4), or text prompts.
  4. **Trimesh**: Repairs holes/normals, scales to millimeters for 3D printing, and exports **`.glb`**, **`.obj`**, and **`.stl`**.

---

## 1. Backend Setup (`server/`)

> Requires **Python 3.11+** and a running local **MySQL** server.

```powershell
cd server
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
```

Edit `server/.env`:
- Set `DATABASE_URL=mysql+pymysql://<user>:<password>@localhost:3306/object_gen_3d` (the backend auto-creates the `object_gen_3d` database on startup if it doesn't exist).
- Set a strong random `JWT_SECRET_KEY`.
- Set `GROQ_API_KEY` from [Groq Console](https://console.groq.com/keys) (optional; gracefully skipped if empty).
- Set `HF_SPACE_ID` to your duplicated TRELLIS Space (e.g., `yourname/TRELLIS`) and `HF_TOKEN` from Hugging Face.
  - To test the entire stack locally **without** calling Hugging Face yet, set `AI_PROVIDER=demo`.

Run the API server:
```powershell
uvicorn app.main:app --reload --port 8000
```

Default seeded admin account (created automatically if no admin exists):
- **Email:** `admin@triplex3d.com`
- **Password:** `Admin@12345`

---

## 2. Frontend Setup (`client/`)

```powershell
cd client
npm install
npm run dev
```

Open **http://localhost:5173** in your browser. Vite proxies `/api/*` directly to `http://127.0.0.1:8000` so `HttpOnly` refresh cookies work seamlessly in local development.
