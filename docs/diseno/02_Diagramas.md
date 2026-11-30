# DIAGRAMAS DE ARQUITECTURA

Los cuatro diagramas describen la revisión de preentrega. El entorno histórico usó el puerto 9080 en LAN; la configuración aislada publica por defecto `127.0.0.1:19080`. El anexo experimental registrará la topología efectiva de cada corrida.

## 1. Contexto

```mermaid
flowchart LR
    O["Operador<br/>Cliente HTTP"]
    Q["Equipo evaluador<br/>Cliente de carga y recolección de evidencia"]
    I["Sistema de inventario y ventas"]
    O -->|"CRUD de productos y registro de ventas"| I
    I -->|"Stock, recibo y estado de despacho"| O
    Q -->|"Consultas, carga de prueba y métricas"| I
    I -->|"Respuestas, correlación y telemetría"| Q
```

## 2. Componentes

```mermaid
flowchart LR
    C["Cliente HTTP"] -->|"REST / JSON"| N["Nginx 1.28<br/>least_conn, DNS Docker dinámico<br/>detección pasiva"]
    N --> P1["Principal 1<br/>API + procesador outbox"]
    N --> P2["Principal 2<br/>API + procesador outbox"]
    N --> P3["Principal 3<br/>API + procesador outbox"]
    P1 -->|"REST privado"| S["Secundario<br/>despacho idempotente"]
    P2 -->|"REST privado"| S
    P3 -->|"REST privado"| S
    P1 -->|"SQL"| D[("PostgreSQL<br/>stock, ventas, outbox y despachos")]
    P2 -->|"SQL"| D
    P3 -->|"SQL"| D
    S -->|"SQL"| D
```

El servicio principal expone `/salud` y `/listo`, pero Nginx no ejecuta sondeos activos. La ruta exacta `/api/ventas` es la única que permite reintentar POST ya enviado. La retención de la intención de despacho ocurre en PostgreSQL, no en una cola local de Nginx ni en memoria de una réplica.

## 3. Arquitectura física

```mermaid
flowchart TB
    K["Cliente de carga u operador<br/>local en pruebas o PC en la LAN histórica"]
    subgraph H["Un solo host de laboratorio<br/>serie histórica: SOYO M2 Plus, Debian 13, Intel N100, 15 GiB RAM"]
        subgraph B["Motor Docker y red privada del proyecto Compose"]
            N["Nginx<br/>80 interno; único puerto publicado"]
            P1["principal1:3000"]
            P2["principal2:3000"]
            P3["principal3:3000"]
            S["secundario:3001"]
            D[("bd:5432")]
            N --> P1 & P2 & P3
            P1 & P2 & P3 --> S
            P1 & P2 & P3 --> D
            S --> D
        end
        V["Volumen Docker pgdata"]
        D --- V
    end
    K -->|"Puerto configurado: 19080 loopback en pruebas; 9080 histórico"| N
```

El balanceador, la base de datos y el motor Docker no están replicados. La caída de una instancia no equivale a la caída del host ni a la pérdida de su red, almacenamiento o sistema operativo.

## 4. Despliegue

```mermaid
flowchart LR
    subgraph C["Servicios del proyecto Compose"]
        N["nginx<br/>nginx:1.28-alpine<br/>BIND_HOST:HTTP_PORT a 80"]
        subgraph R["Activo un subconjunto de 1 a 3 servicios para E4"]
            P1["principal1<br/>build servicios/principal<br/>3000"]
            P2["principal2<br/>build servicios/principal<br/>3000"]
            P3["principal3<br/>build servicios/principal<br/>3000"]
        end
        S["secundario<br/>build servicios/secundario<br/>3001 privado"]
        D[("bd<br/>postgres:16-alpine<br/>5432 privado + pgdata")]
        N -->|"DNS por nombre de servicio"| P1 & P2 & P3
        P1 & P2 & P3 --> S
        P1 & P2 & P3 & S -.->|"depends_on: service_healthy"| D
    end
```

La base se valida al arrancar con un healthcheck de PostgreSQL. No hay una dependencia fija de arranque de Nginx respecto de `principal1`: el upstream resuelve `principal1/2/3` con DNS y detecta fallos pasivamente. Solo Nginx mapea un puerto al host; la [definición Compose](<../06_Codigo/inventario-distribuido/docker-compose.yml>) establece redes, montaje de configuración y scripts de inicialización.

## 5. Secuencia de una venta y recuperación

```mermaid
sequenceDiagram
    participant C as Cliente
    participant N as Nginx
    participant P as Principal
    participant B as PostgreSQL
    participant S as Secundario
    C->>N: POST /api/ventas con Idempotency-Key
    N->>P: Venta y X-Request-Id
    P->>B: Transacción local: venta, stock, movimientos y outbox
    B-->>P: COMMIT
    P->>S: POST /despachos con identificador correlacionado
    alt Confirmación en línea
        S->>B: Persistir o recuperar despacho único
        S-->>P: Despacho confirmado
        P->>B: Registrar confirmación y cerrar pendiente
        P-->>N: 201 venta confirmada
        N-->>C: 201
    else Fallo remoto o timeout
        P-->>N: 202 confirmacion_pendiente
        N-->>C: 202
        Note over P,B: Una instancia reclama la intención durable y reintenta
        P->>S: POST /despachos sin descontar stock
        S->>B: Persistir o recuperar despacho único
        S-->>P: Despacho confirmado
        P->>B: Actualizar la venta y cerrar pendiente
    end
```

```mermaid
stateDiagram-v2
    state "Confirmación pendiente" as Pendiente
    state "Confirmada" as Confirmada
    [*] --> Pendiente: Commit de la venta y outbox
    Pendiente --> Pendiente: Fallo o timeout del despacho
    Pendiente --> Confirmada: Despacho confirmado y estado persistido
```

El rechazo por stock no crea una venta. El replay de una clave con cuerpo igual devuelve el estado actual; un cuerpo distinto no causa una transición, sino un conflicto.
