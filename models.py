from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

Unit = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Title = Annotated[str, Field(min_length=1, max_length=100)]
Format = Literal["verticale", "orizzontale", "quadrato"]
FORMATS = {"verticale": (210, 297), "orizzontale": (297, 210), "quadrato": (210, 210)}


class NewBook(BaseModel):
    title: Title
    format: Format = "verticale"


class Photo(BaseModel):
    id: UUID
    name: str = Field(max_length=1024)
    width: int = Field(default=0, ge=0)
    height: int = Field(default=0, ge=0)
    x: Unit
    y: Unit
    angle: float = Field(ge=-15, le=15)


class Crop(BaseModel):
    fx: Unit = 0.5
    fy: Unit = 0.5


class Frame(Crop):
    id: UUID
    photo: UUID
    x: float = Field(ge=-2, le=1)
    y: Unit
    w: float = Field(gt=0, le=2)
    h: float = Field(gt=0, le=1)
    # Optional clipping after a single leaf is detached from its facing page.
    clip: tuple[Unit, Unit] = (0, 1)


class Spread(BaseModel):
    frames: list[Frame] = Field(default_factory=list)
    pages: Literal[1, 2] = 2


class Book(NewBook):
    revision: int = 0
    photos: list[Photo] = Field(default_factory=list)
    cover: UUID | None = None
    coverCrop: Crop = Field(default_factory=Crop)
    spreads: list[Spread] = Field(default_factory=lambda: [Spread()], min_length=1)
    mode: Literal["gallery", "desk"] = "gallery"

    @model_validator(mode="after")
    def check_references(self):
        ids = {p.id for p in self.photos}
        if len(ids) != len(self.photos) or (self.cover and self.cover not in ids):
            raise ValueError("Selezione foto incoerente")
        if any(f.photo not in ids for s in self.spreads for f in s.frames):
            raise ValueError("Foto mancante nella selezione")
        return self
