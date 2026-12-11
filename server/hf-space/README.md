# Hosting TRELLIS on Hugging Face ZeroGPU (Free Account)

Your FastAPI backend calls TRELLIS remotely over HTTPS using `gradio_client`—you do **not** need a local GPU or to clone `microsoft/TRELLIS.git` locally.

## Step 1: Duplicate the Official TRELLIS Space
1. Sign in to [Hugging Face](https://huggingface.co) (free account > 30 days old with verified email).
2. Open the official **`microsoft/TRELLIS`** Space (supports Image-to-3D, Multi-Image-to-3D, and Text-to-3D depending on the Space variant; `microsoft/TRELLIS.2` also works for Image-to-3D).
3. Click **⋮ (Menu) → Duplicate this Space**.
4. Set Hardware to **ZeroGPU (Free)** and keep the Space **Public** or **Private** (with your `HF_TOKEN`).

## Step 2: Configure `server/.env`
Copy `server/.env.example` to `server/.env` and set:

```env
AI_PROVIDER=trellis_hf
HF_SPACE_ID=your-hf-username/TRELLIS
HF_TOKEN=hf_xxxxxxxxxxxxxxxxxxxxxxxxx
GROQ_API_KEY=gsk_xxxxxxxxxxxxxxxxxxxxxxxxx
DATABASE_URL=mysql+pymysql://root:your_mysql_password@localhost:3306/object_gen_3d
```

## Offline / UI Testing Mode
If you want to test the full React + Three.js viewer + MySQL + Auth + `.glb`/`.obj`/`.stl` export flow before linking Hugging Face ZeroGPU, set:

```env
AI_PROVIDER=demo
```

This generates clean procedural 3D meshes via `trimesh` locally so every endpoint and viewer control works without external GPU calls.
