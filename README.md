# PS5 Payloads (jhoy)

Fuente personal para [PS5 Payload Manager](https://github.com/itsPLK/ps5-payload-manager).

## Uso

En PS5 Payload Manager: **Settings -> Manage Sources -> Add Source**:

```
https://jhoyforjoy.github.io/ps-ploadmadeforjhoy/payloads.json
```

## Como funciona

- El workflow `.github/workflows/build.yml` se ejecuta cada hora, en cada push a `main` y a mano desde la pestana Actions.
- `scripts/build.mjs` lee `projects.json` y, para cada proyecto, mira **todas** sus releases de GitHub (estable, beta, alpha, nightly, experimental...) y coge **solo la mas reciente publicada**, sin importar el canal.
- Cada payload tiene una unica entrada con `id` fijo y la version en `version`/`filename`, asi que Payload Manager lo detecta como actualizacion.
- Los enlaces van directos a la release original de GitHub; aqui no se re-aloja ningun binario.
- `icons.json` guarda los iconos en el formato del manager; se toma el icono del mirror de itsPLK si existe, si no una imagen del repo o el avatar del autor.
- Solo se aceptan archivos `.elf` y `.bin` (el limite del parser de fuentes personalizadas del manager). Las releases que solo publican `.zip`, `.exfat`, `.ffpfsc`, etc. no se pueden incluir; si un proyecto cambia a uno de esos formatos, el build falla para avisar.

## Anadir o quitar payloads

Edita `projects.json` (una entrada por payload, con `repo` y `asset`), haz commit y el workflow se ejecuta solo. `overrides` para iconos: campo `icon` con una URL de imagen.

## Aviso

Es solo un indice de enlaces a releases de terceros. No esta afiliado a los autores ni a PS5 Payload Manager; todo pertenece a sus respectivos autores y se usa bajo tu responsabilidad.
