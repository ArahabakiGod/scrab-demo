export function validateHomeLabData(data, itemIds) {
  const errors = [];
  const error = (message) => errors.push(`home-lab: ${message}`);
  const positive = (n) => Number.isFinite(n) && n > 0;
  const vector = (v, length, predicate) =>
    Array.isArray(v) && v.length === length && v.every(predicate);
  const models = ["table", "chair", "bottle", "bucket", "rug", "frame"];
  const surfaces = ["floor", "table", "shelf", "wall"];
  if (!["speed", "radius", "height", "spriteWidth"].every((key) => positive(data.walk?.[key])))
    error("нужны положительные размеры и скорость краба");
  if (!["width", "depth", "height"].every((key) => positive(data.room?.[key])))
    error("нужны положительные размеры комнаты");
  if (
    !["width", "depth"].every((key) => positive(data.shelf?.[key])) ||
    !["x", "y", "z"].every((key) => Number.isFinite(data.shelf?.[key]))
  )
    error("неверная геометрия полки");
  if (
    !models.every((id) => data.items?.[id]) ||
    Object.keys(data.items ?? {}).length !== models.length
  )
    error("состав вещей должен совпадать с шестью моделями клиента");
  for (const [id, item] of Object.entries(data.items ?? {})) {
    if (!itemIds.has(item.itemId))
      error(`${id}: неизвестный игровой предмет ${item.itemId}`);
    if (
      !Array.isArray(item.modes) ||
      !item.modes.length ||
      item.modes.some((mode) => !["stand", "lay", "hang"].includes(mode))
    ) {
      error(`${id}: неверные позы`);
      continue;
    }
    if (
      !Array.isArray(item.surfaces) ||
      !item.surfaces.length ||
      item.surfaces.some((s) => !surfaces.includes(s))
    )
      error(`${id}: неверные поверхности`);
    for (const mode of item.modes) {
      if (!vector(item.support?.[mode], 2, positive))
        error(`${id}.${mode}: нужна площадь опоры`);
      if (!Array.isArray(item.bodies?.[mode])) {
        error(
          `${id}.${mode}: нужны тела столкновения (коврик — пустой список)`,
        );
        continue;
      }
      for (const body of item.bodies[mode])
        if (
          !vector(body.center, 3, Number.isFinite) ||
          !vector(body.size, 3, positive)
        )
          error(`${id}.${mode}: неверное тело столкновения`);
    }
  }
  if (
    !["width", "depth", "height"].every((key) =>
      positive(data.items?.table?.top?.[key]),
    )
  )
    error("столу нужна площадка");
  if (
    !Array.isArray(data.initial) ||
    data.initial.length !== models.length ||
    new Set(data.initial.map((p) => p.id)).size !== models.length
  )
    error(
      "в начальной расстановке каждая вещь должна встретиться ровно один раз",
    );
  for (const p of data.initial ?? []) {
    const def = data.items?.[p.id];
    if (
      !def ||
      !def.modes.includes(p.mode) ||
      !def.surfaces.includes(p.surface) ||
      ![p.x, p.z, p.angle].every(Number.isFinite)
    )
      error(`${p.id}: неверная начальная поза`);
  }
  return errors;
}
