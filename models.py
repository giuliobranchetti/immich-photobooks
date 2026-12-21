from collections import defaultdict
from math import isclose
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

Unit = Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
Title = Annotated[str, Field(min_length=1, max_length=100)]
Format = Literal["verticale", "orizzontale", "quadrato"]
FORMATS = {"verticale": (210, 297), "orizzontale": (297, 210), "quadrato": (210, 210)}


class NewBook(BaseModel):
    title: Title
    format: Format = "orizzontale"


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
    # Fitting one dimension exactly may put the other beyond the page edge.
    x: float = Field(le=1, allow_inf_nan=False)
    y: float = Field(le=1, allow_inf_nan=False)
    w: float = Field(gt=0, allow_inf_nan=False)
    h: float = Field(gt=0, allow_inf_nan=False)
    locked: bool = False
    # Optional clipping after a single leaf is detached from its facing page.
    clip: tuple[Unit, Unit] = (0, 1)


class CoverPhoto(Crop):
    x: float = Field(default=0, le=1, allow_inf_nan=False)
    y: float = Field(default=0, le=1, allow_inf_nan=False)
    w: float = Field(default=1, gt=0, allow_inf_nan=False)
    h: float = Field(default=1, gt=0, allow_inf_nan=False)
    locked: bool = False


class TitleStyle(BaseModel):
    align: Literal["left", "center", "right"] = "left"
    font: Literal["serif", "sans", "mono"] = "serif"
    size: float = Field(default=0.102, ge=0.03, le=0.2)


class Spread(BaseModel):
    frames: list[Frame] = Field(default_factory=list)
    pages: Literal[1, 2] = 2

    @model_validator(mode="after")
    def reunite_legacy_fragments(self):
        """Recognize the complementary masks written by the old page packer."""
        if self.pages != 2:
            return self
        by_photo = defaultdict(list)
        for frame in self.frames:
            by_photo[frame.photo].append(frame)
        redundant = set()
        for placements in by_photo.values():
            if len(placements) != 2:
                continue
            left, right = sorted(placements, key=lambda f: f.clip[0])
            split = left.clip[1]
            if not (
                left.clip[0] == 0
                and right.clip[1] == 1
                and 0 < split < 1
                and isclose(split, right.clip[0], abs_tol=1e-8)
                and isclose(right.x + split * right.w, 0.5, abs_tol=1e-8)
                and (left.fx, left.fy) == (right.fx, right.fy)
            ):
                continue
            same_box = all(
                isclose(getattr(left, k), getattr(right, k), abs_tol=1e-8)
                for k in ("x", "y", "w", "h")
            )
            # A reduced left placement and its untouched overflow at the fold.
            shrunk_left = (
                split > 0.5
                and left.x + left.w <= 0.5
                and left.w < right.w
                and left.h <= right.h
            )
            if same_box or shrunk_left:
                left.clip = (0, 1)
                redundant.add(right.id)
        if redundant:
            self.frames = [f for f in self.frames if f.id not in redundant]
        return self


Margin = Annotated[float, Field(ge=0, le=100, allow_inf_nan=False)]


class Margins(BaseModel):
    top: Margin = 0
    bottom: Margin = 0
    left: Margin = 0
    right: Margin = 0


class Book(NewBook):
    frameRatio: Literal["original", "3:2", "4:3", "1:1", "16:9", "2:3", "3:4", "9:16"] = "original"
    margins: Margins = Field(default_factory=Margins)
    revision: int = 0
    photos: list[Photo] = Field(default_factory=list)
    cover: UUID | None = None
    coverCrop: CoverPhoto = Field(default_factory=CoverPhoto)
    titleStyle: TitleStyle = Field(default_factory=TitleStyle)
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
