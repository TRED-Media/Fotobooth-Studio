import uvicorn

from .app import create_app
from .config import load_settings

if __name__ == "__main__":
    s = load_settings()
    uvicorn.run(create_app(s), host=s.host, port=s.port, log_level="info")
