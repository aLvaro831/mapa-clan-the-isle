# Mapa de clan para The Isle

Mapa web compartido para un clan del juego The Isle: cada persona comparte su posición y todo el clan ve los marcadores en directo.

![Mapa con marcadores, una posición compartida y una ruta](capturas/mapa.jpg)

## Qué tiene

- Marcadores y posiciones que se actualizan solos en todas las pantallas, con Server-Sent Events.
- Dos roles con contraseña: los miembros comparten su posición y los líderes además ponen y quitan marcadores. Los permisos se comprueban en el servidor.
- Entiende las coordenadas tal como las copia el juego, por ejemplo `-120,450.100, 85,300.250, 12,000.000`.
- Dibuja la ruta en línea recta hasta un punto, con la distancia y la dirección.
- Los puntos del clan solo se envían después de poner la contraseña.
- Servidor sin dependencias: solo los módulos de Node.js.

**Tecnologías:** JavaScript, Node.js, Leaflet, Server-Sent Events y Docker.

## Probarlo

Necesitas Node.js 18 o posterior.

```
npm run demo
```

Abre `http://localhost:8080` y entra con `miembro` o con `lider`. Son contraseñas de ejemplo, solo para probar en tu ordenador.

## Usarlo de verdad

| Variable | Para qué sirve |
|---|---|
| `MEMBER_KEY` | Contraseña de los miembros. Obligatoria. |
| `LEADER_KEY` | Contraseña de los líderes, distinta de la anterior. Obligatoria. |
| `PORT` | Puerto. Por defecto, 8080. |
| `DATA_FILE` | Archivo donde guardar los marcadores. Sin él, se pierden al reiniciar. |

Define las variables y arranca con `npm start`, o usa el `Dockerfile`. Los puntos fijos del clan se editan en `spots.json`.

## Sobre esta versión

Es la versión pública del proyecto. Los puntos de `spots.json` son ejemplos y `public/mapa.svg` es un dibujo esquemático propio, no el mapa real del juego. Puedes cambiarlo por otra imagen que cubra las mismas coordenadas.

Proyecto de aficionado, sin relación con los creadores de The Isle.
