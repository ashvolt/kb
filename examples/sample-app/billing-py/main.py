from fastapi import APIRouter, FastAPI
from sqlalchemy import Column, Integer, Numeric, String
from sqlalchemy.orm import declarative_base

Base = declarative_base()
app = FastAPI()
router = APIRouter(prefix="/billing")


class Invoice(Base):
    __tablename__ = "invoices"
    id = Column(Integer, primary_key=True)
    order_id = Column(String)
    amount = Column(Numeric)
    status = Column(String)


@router.get("/invoices/{invoice_id}")
def get_invoice(invoice_id: int):
    ...


@router.post("/invoices")
def create_invoice(order_id: str):
    ...


app.include_router(router)
