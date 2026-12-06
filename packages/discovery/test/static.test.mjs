// Static scanner: route composition across files. Run: pnpm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { scanRepo } from "../dist/index.js";

async function repo(files) {
  const root = await mkdtemp(path.join(tmpdir(), "kbx-static-"));
  for (const [f, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), text);
  }
  return root;
}

const endpoints = (r) =>
  r.facts
    .filter((f) => f.kind === "endpoint")
    .map((f) => `${f.method} ${f.path}`)
    .sort();

test("fastapi: include_router prefixes compose across modules (aliases, nesting, relative imports)", async () => {
  const root = await repo({
    "app/main.py": `from fastapi import FastAPI
from app.core.config import settings
from app.api.routes.api import router as api_router

app = FastAPI()
app.include_router(api_router, prefix=settings.api_prefix)
`,
    "app/api/routes/api.py": `from fastapi import APIRouter
from app.api.routes import users, tags
from app.api.routes.articles import api as articles

router = APIRouter()
router.include_router(users.router, tags=["users"], prefix="/users")
router.include_router(
    tags.router,
    prefix="/tags",
)
router.include_router(articles.router)
`,
    "app/api/routes/users.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("/{username}")
async def get_user(username: str): ...

@router.post("", name="users:create")
async def create_user(): ...
`,
    "app/api/routes/tags.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("")
async def list_tags(): ...
`,
    "app/api/routes/articles/api.py": `from fastapi import APIRouter
from . import articles_resource
from .comments import router as comments_router

router = APIRouter()
router.include_router(articles_resource.router, prefix="/articles")
router.include_router(comments_router, prefix="/articles/{slug}/comments")
`,
    "app/api/routes/articles/articles_resource.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("/{slug}")
async def get_article(slug: str): ...
`,
    "app/api/routes/articles/comments.py": `from fastapi import APIRouter
router = APIRouter()

@router.delete("/{comment_id}")
async def delete_comment(slug: str, comment_id: int): ...
`,
    "tests/test_errors.py": `from fastapi import APIRouter
router = APIRouter()

@router.get("/wrong_path/{param}")
async def fake(): ...
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.py"], exclude: ["**/tests/**"] });
    assert.deepEqual(endpoints(r), [
      "DELETE /articles/{slug}/comments/{comment_id}",
      "GET /articles/{slug}",
      "GET /tags",
      "GET /users/{username}",
      "POST /users",
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("fastapi / flask in one file: local router prefix and blueprint url_prefix", async () => {
  const root = await repo({
    "billing.py": `from fastapi import APIRouter, FastAPI
app = FastAPI()
router = APIRouter(prefix="/billing")

@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: int): ...

app.include_router(router, prefix="/api")
`,
    "shop/__init__.py": `from flask import Flask
from .views import bp

app = Flask(__name__)
app.register_blueprint(bp, url_prefix="/shop")
`,
    "shop/views.py": `from flask import Blueprint
bp = Blueprint("shop", __name__)

@bp.route("/cart", methods=["GET", "POST"])
def cart(): ...
`,
  });
  try {
    const r = await scanRepo({ repo: root, include: ["**/*.py"], exclude: [] });
    assert.deepEqual(endpoints(r), ["GET /api/billing/invoices/{invoice_id}", "GET /shop/cart", "POST /shop/cart"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
