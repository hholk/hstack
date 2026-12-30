"""Validate the JSON Schema subset used in contracts/. Unknown keywords raise, so a
schema can never silently stop checking something."""
import re

TYPES = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None)}
KNOWN = {"$schema", "$id", "title", "description", "type", "const", "enum", "required",
         "properties", "additionalProperties", "propertyNames", "maxProperties", "items",
         "minItems", "maxItems", "pattern", "minLength", "maxLength", "minimum", "maximum"}


def _is(value, name):
    if name == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if name == "number":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    return isinstance(value, TYPES[name])


def errors(value, schema, path="$"):
    unknown = set(schema) - KNOWN
    if unknown:
        raise ValueError(f"unsupported schema keywords at {path}: {sorted(unknown)}")
    if "type" in schema:
        names = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(_is(value, n) for n in names):
            return [f"{path}: expected {'/'.join(names)}"]
    out = []
    if "const" in schema and value != schema["const"]:
        out.append(f"{path}: expected constant")
    if "enum" in schema and value not in schema["enum"]:
        out.append(f"{path}: not an allowed value")
    if isinstance(value, str):
        if "pattern" in schema and not re.fullmatch(schema["pattern"], value):
            out.append(f"{path}: pattern mismatch")
        if len(value) < schema.get("minLength", 0) or len(value) > schema.get("maxLength", 1 << 30):
            out.append(f"{path}: bad length")
    if _is(value, "number"):
        if value < schema.get("minimum", value) or value > schema.get("maximum", value):
            out.append(f"{path}: out of range")
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0) or len(value) > schema.get("maxItems", 1 << 30):
            out.append(f"{path}: bad item count")
        for i, item in enumerate(value):
            out += errors(item, schema.get("items", {}), f"{path}[{i}]")
    if isinstance(value, dict):
        props, extra = schema.get("properties", {}), schema.get("additionalProperties", True)
        out += [f"{path}: missing {k}" for k in schema.get("required", []) if k not in value]
        if len(value) > schema.get("maxProperties", 1 << 30):
            out.append(f"{path}: too many properties")
        for key, item in value.items():
            if "propertyNames" in schema:
                out += errors(key, schema["propertyNames"], f"{path}.<name>")
            if key in props:
                out += errors(item, props[key], f"{path}.{key}")
            elif extra is False:
                out.append(f"{path}: unexpected property")  # never echo the name: it may be data
            elif isinstance(extra, dict):
                out += errors(item, extra, f"{path}.<extra>")
    return out
