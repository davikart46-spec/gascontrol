"""
GásControl - Servidor (back-end)

O que este arquivo faz:
  1. Cria o banco de dados (gascontrol.db) na primeira vez que roda
  2. Entrega a tela (os arquivos da pasta "public")
  3. Responde aos pedidos da tela (API): a tela pede, o servidor roda
     o SQL no banco e devolve o resultado em JSON

Para rodar (a instalação do Flask é só na primeira vez):
    pip install flask
    python servidor.py

Depois abra no navegador:  http://localhost:8000
(Não abra o index.html com duplo clique: a tela precisa do servidor.)
"""

import mimetypes
import os
import sqlite3
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from pathlib import Path

from flask import Flask, jsonify, request, send_from_directory
from werkzeug.exceptions import HTTPException

# Evita um problema comum no Windows: .js servido com o tipo errado
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/css", ".css")

PASTA = Path(__file__).resolve().parent
PUBLIC = PASTA / "public"
DB_PATH = os.environ.get("GASCONTROL_DB", str(PASTA / "gascontrol.db"))
PORTA = int(os.environ.get("PORT", "8000"))

PAGAMENTOS = ("Pix", "Dinheiro", "Cartão")
PERIODOS = {"todos": None, "hoje": 1, "7dias": 7, "30dias": 30}

# id, nome, preço de venda, custo, estoque inicial
PRODUTOS_INICIAIS = [
    ("p13", "Gás P13", 120.00, 85.00, 50),
    ("p45", "Gás P45", 390.00, 300.00, 15),
    ("agua", "Água Mineral 20 L", 15.00, 8.00, 100),
]

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 20_000  # recusa pedidos gigantes


# ===============================================================
# 1. BANCO DE DADOS
# ===============================================================

SCHEMA = """
CREATE TABLE IF NOT EXISTS produtos (
    id               TEXT PRIMARY KEY,            -- 'p13', 'p45', 'agua'
    nome             TEXT NOT NULL,
    preco            REAL NOT NULL CHECK (preco >= 0),
    custo            REAL NOT NULL CHECK (custo >= 0),
    estoque          INTEGER NOT NULL DEFAULT 0 CHECK (estoque >= 0),
    estoque_inicial  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS clientes (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    nome      TEXT NOT NULL,
    telefone  TEXT,
    endereco  TEXT
);

CREATE TABLE IF NOT EXISTS vendas (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    cliente_id       INTEGER,                     -- vazio = cliente não informado
    data_venda       TEXT NOT NULL,
    forma_pagamento  TEXT NOT NULL
                     CHECK (forma_pagamento IN ('Pix', 'Dinheiro', 'Cartão')),
    FOREIGN KEY (cliente_id) REFERENCES clientes(id)
);

CREATE TABLE IF NOT EXISTS itens_venda (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    venda_id        INTEGER NOT NULL,
    produto_id      TEXT NOT NULL,
    quantidade      INTEGER NOT NULL CHECK (quantidade > 0),
    preco_unitario  REAL NOT NULL,                -- preço NO MOMENTO da venda
    custo_unitario  REAL NOT NULL,                -- custo NO MOMENTO da venda
    FOREIGN KEY (venda_id)   REFERENCES vendas(id),
    FOREIGN KEY (produto_id) REFERENCES produtos(id)
);

CREATE TABLE IF NOT EXISTS movimentacoes_estoque (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    data_mov    TEXT NOT NULL,
    produto_id  TEXT NOT NULL,
    tipo        TEXT NOT NULL CHECK (tipo IN ('entrada', 'saida')),
    quantidade  INTEGER NOT NULL CHECK (quantidade > 0),
    motivo      TEXT NOT NULL,
    FOREIGN KEY (produto_id) REFERENCES produtos(id)
);

-- Índices: deixam as buscas por data e por venda rápidas
CREATE INDEX IF NOT EXISTS idx_vendas_data  ON vendas(data_venda);
CREATE INDEX IF NOT EXISTS idx_itens_venda  ON itens_venda(venda_id);
"""


@contextmanager
def banco():
    """Abre uma conexão com o banco e fecha no final."""
    conn = sqlite3.connect(DB_PATH, timeout=10, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")  # liga a checagem das chaves
    try:
        yield conn
    finally:
        conn.close()


@contextmanager
def transacao(conn):
    """
    BEGIN ... COMMIT. Se der qualquer erro no meio, faz ROLLBACK
    e desfaz tudo (nunca fica venda gravada sem o estoque baixar).
    """
    conn.execute("BEGIN IMMEDIATE")  # trava a escrita: uma venda por vez
    try:
        yield
        conn.execute("COMMIT")
    except BaseException:
        conn.execute("ROLLBACK")
        raise


def criar_banco():
    with banco() as conn:
        conn.executescript(SCHEMA)

        # Produtos iniciais: só entram se a tabela estiver vazia
        if conn.execute("SELECT COUNT(*) FROM produtos").fetchone()[0] == 0:
            conn.executemany(
                "INSERT INTO produtos "
                "(id, nome, preco, custo, estoque, estoque_inicial) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                [(i, n, p, c, e, e) for (i, n, p, c, e) in PRODUTOS_INICIAIS],
            )


# ===============================================================
# 2. REGRAS DO SISTEMA (cada função roda o SQL de uma parte da tela)
# ===============================================================

class ErroApi(Exception):
    """Erro "esperado" (dado inválido, falta de estoque...)."""

    def __init__(self, mensagem, status=400):
        super().__init__(mensagem)
        self.mensagem = mensagem
        self.status = status


def agora():
    return datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def quantidade_valida(valor):
    # True/False também são "int" no Python, por isso barramos à parte
    if (
        isinstance(valor, bool)
        or not isinstance(valor, int)
        or valor <= 0
        or valor > 1_000_000
    ):
        raise ErroApi("Informe uma quantidade inteira válida.")
    return valor


def buscar_produto(conn, produto_id):
    if not isinstance(produto_id, str):
        raise ErroApi("Produto inválido.")

    produto = conn.execute(
        "SELECT id, nome, preco, custo, estoque FROM produtos WHERE id = ?",
        (produto_id,),
    ).fetchone()

    if produto is None:
        raise ErroApi("Produto inválido.")
    return produto


def listar_produtos():
    with banco() as conn:
        linhas = conn.execute(
            "SELECT id, nome, preco, estoque, estoque_inicial "
            "FROM produtos ORDER BY rowid"
        ).fetchall()

    # O custo NÃO sai daqui de propósito: o navegador só recebe
    # o que realmente precisa saber (princípio do menor privilégio).
    return [
        {
            "id": p["id"],
            "nome": p["nome"],
            "preco": p["preco"],
            "estoque": p["estoque"],
            "estoqueInicial": p["estoque_inicial"],
        }
        for p in linhas
    ]


def registrar_venda(corpo):
    quantidade = quantidade_valida(corpo.get("quantidade"))
    pagamento = corpo.get("pagamento")
    cliente = corpo.get("cliente", "")

    if pagamento not in PAGAMENTOS:
        raise ErroApi("Pagamento inválido.")
    if not isinstance(cliente, str):
        raise ErroApi("Cliente inválido.")
    cliente = cliente.strip()[:100]

    with banco() as conn:
        with transacao(conn):
            # O preço e o custo vêm do BANCO, nunca do navegador
            produto = buscar_produto(conn, corpo.get("produtoId"))

            if quantidade > produto["estoque"]:
                raise ErroApi(
                    f"Estoque insuficiente! Disponível: {produto['estoque']}"
                )

            # Cliente: usa o que já existe com esse nome ou cadastra um novo
            cliente_id = None
            if cliente:
                achado = conn.execute(
                    "SELECT id FROM clientes WHERE nome = ? COLLATE NOCASE",
                    (cliente,),
                ).fetchone()

                if achado:
                    cliente_id = achado["id"]
                else:
                    cliente_id = conn.execute(
                        "INSERT INTO clientes (nome) VALUES (?)", (cliente,)
                    ).lastrowid

            venda_id = conn.execute(
                "INSERT INTO vendas (cliente_id, data_venda, forma_pagamento) "
                "VALUES (?, ?, ?)",
                (cliente_id, agora(), pagamento),
            ).lastrowid

            conn.execute(
                "INSERT INTO itens_venda "
                "(venda_id, produto_id, quantidade, preco_unitario, custo_unitario) "
                "VALUES (?, ?, ?, ?, ?)",
                (
                    venda_id,
                    produto["id"],
                    quantidade,
                    produto["preco"],
                    produto["custo"],
                ),
            )

            # Se o estoque ficasse negativo, o CHECK do banco derrubaria
            # tudo (rede de segurança extra)
            conn.execute(
                "UPDATE produtos SET estoque = estoque - ? WHERE id = ?",
                (quantidade, produto["id"]),
            )

    return {
        "id": venda_id,
        "produtoNome": produto["nome"],
        "quantidade": quantidade,
        "total": round(produto["preco"] * quantidade, 2),
    }


def dashboard(periodo):
    if periodo not in PERIODOS:
        raise ErroApi("Período inválido.")

    dias = PERIODOS[periodo]
    inicio = (
        None
        if dias is None
        else (date.today() - timedelta(days=dias - 1)).isoformat()
    )
    filtro = {"inicio": inicio}  # None = sem filtro (todo o período)

    with banco() as conn:
        # Cards: faturamento, custo, unidades e número de vendas
        r = conn.execute(
            """
            SELECT COUNT(DISTINCT v.id)                                AS vendas,
                   COALESCE(SUM(i.quantidade), 0)                      AS unidades,
                   COALESCE(SUM(i.quantidade * i.preco_unitario), 0)   AS faturamento,
                   COALESCE(SUM(i.quantidade * i.custo_unitario), 0)   AS custo
            FROM vendas v
            JOIN itens_venda i ON i.venda_id = v.id
            WHERE (:inicio IS NULL OR date(v.data_venda) >= :inicio)
            """,
            filtro,
        ).fetchone()

        estoque_total = conn.execute(
            "SELECT COALESCE(SUM(estoque), 0) FROM produtos"
        ).fetchone()[0]

        # Gráfico de pizza: unidades vendidas por produto
        # (LEFT JOIN: o produto aparece mesmo sem nenhuma venda no período)
        por_produto = conn.execute(
            """
            SELECT p.id, p.nome, COALESCE(SUM(x.quantidade), 0) AS quantidade
            FROM produtos p
            LEFT JOIN (
                SELECT i.produto_id, i.quantidade
                FROM itens_venda i
                JOIN vendas v ON v.id = i.venda_id
                WHERE (:inicio IS NULL OR date(v.data_venda) >= :inicio)
            ) x ON x.produto_id = p.id
            GROUP BY p.id, p.nome
            ORDER BY p.rowid
            """,
            filtro,
        ).fetchall()

        # Gráfico de linha: faturamento de cada dia
        por_dia = conn.execute(
            """
            SELECT date(v.data_venda)                    AS dia,
                   SUM(i.quantidade * i.preco_unitario)  AS total
            FROM vendas v
            JOIN itens_venda i ON i.venda_id = v.id
            WHERE (:inicio IS NULL OR date(v.data_venda) >= :inicio)
            GROUP BY dia
            ORDER BY dia
            """,
            filtro,
        ).fetchall()

        # Tabela "Últimas Vendas" (LEFT JOIN: venda sem cliente também aparece)
        ultimas = conn.execute(
            """
            SELECT v.id, v.data_venda,
                   COALESCE(c.nome, 'Não informado')       AS cliente,
                   p.nome                                  AS produto,
                   i.quantidade,
                   v.forma_pagamento,
                   i.quantidade * i.preco_unitario         AS total
            FROM vendas v
            JOIN itens_venda i  ON i.venda_id = v.id
            JOIN produtos p     ON p.id = i.produto_id
            LEFT JOIN clientes c ON c.id = v.cliente_id
            WHERE (:inicio IS NULL OR date(v.data_venda) >= :inicio)
            ORDER BY v.data_venda DESC, v.id DESC, i.id
            LIMIT 20
            """,
            filtro,
        ).fetchall()

        estoque = conn.execute(
            "SELECT id, nome, estoque, estoque_inicial "
            "FROM produtos ORDER BY rowid"
        ).fetchall()

    faturamento = r["faturamento"]
    lucro = faturamento - r["custo"]

    return {
        "indicadores": {
            "faturamento": round(faturamento, 2),
            "lucro": round(lucro, 2),
            "totalVendas": r["vendas"],
            "produtosVendidos": r["unidades"],
            "ticketMedio": round(faturamento / r["vendas"], 2) if r["vendas"] else 0,
            "margem": round(lucro / faturamento * 100, 2) if faturamento else 0,
            "estoqueTotal": estoque_total,
        },
        "porProduto": [
            {"id": p["id"], "nome": p["nome"], "quantidade": p["quantidade"]}
            for p in por_produto
        ],
        "faturamentoPorDia": [
            {"dia": d["dia"], "total": round(d["total"], 2)} for d in por_dia
        ],
        "ultimasVendas": [
            {
                "id": v["id"],
                "data": v["data_venda"],
                "cliente": v["cliente"],
                "produtoNome": v["produto"],
                "quantidade": v["quantidade"],
                "pagamento": v["forma_pagamento"],
                "total": round(v["total"], 2),
            }
            for v in ultimas
        ],
        "estoque": [
            {
                "id": e["id"],
                "nome": e["nome"],
                "estoque": e["estoque"],
                "estoqueInicial": e["estoque_inicial"],
            }
            for e in estoque
        ],
    }


def listar_movimentacoes():
    with banco() as conn:
        linhas = conn.execute(
            """
            SELECT m.data_mov, p.nome, m.tipo, m.quantidade, m.motivo
            FROM movimentacoes_estoque m
            JOIN produtos p ON p.id = m.produto_id
            ORDER BY m.data_mov DESC, m.id DESC
            LIMIT 200
            """
        ).fetchall()

    return [
        {
            "data": m["data_mov"],
            "produtoNome": m["nome"],
            "tipo": m["tipo"],
            "quantidade": m["quantidade"],
            "motivo": m["motivo"],
        }
        for m in linhas
    ]


def registrar_movimentacao(corpo):
    tipo = corpo.get("tipo")
    quantidade = quantidade_valida(corpo.get("quantidade"))
    motivo = corpo.get("motivo")

    if tipo not in ("entrada", "saida"):
        raise ErroApi("Produto ou movimentação inválida.")
    if not isinstance(motivo, str) or not motivo.strip():
        raise ErroApi("Informe o motivo da movimentação.")
    motivo = motivo.strip()[:120]

    with banco() as conn:
        with transacao(conn):
            produto = buscar_produto(conn, corpo.get("produtoId"))

            if tipo == "saida" and quantidade > produto["estoque"]:
                raise ErroApi(
                    f"Estoque insuficiente! Disponível: {produto['estoque']}"
                )

            variacao = quantidade if tipo == "entrada" else -quantidade

            conn.execute(
                "UPDATE produtos SET estoque = estoque + ? WHERE id = ?",
                (variacao, produto["id"]),
            )
            conn.execute(
                "INSERT INTO movimentacoes_estoque "
                "(data_mov, produto_id, tipo, quantidade, motivo) "
                "VALUES (?, ?, ?, ?, ?)",
                (agora(), produto["id"], tipo, quantidade, motivo),
            )

    return {
        "produtoNome": produto["nome"],
        "tipo": tipo,
        "quantidade": quantidade,
        "estoque": produto["estoque"] + variacao,
    }


# ===============================================================
# 3. ROTAS (os "endereços" que a tela chama)
# ===============================================================

def corpo_json():
    # Só aceita JSON de verdade (Content-Type: application/json).
    # Isso também barra formulários de outros sites tentando
    # mandar pedidos escondidos para o seu servidor.
    corpo = request.get_json(silent=True)
    if not isinstance(corpo, dict):
        raise ErroApi("Envie os dados em formato JSON.")
    return corpo


@app.get("/api/produtos")
def api_produtos():
    return jsonify(listar_produtos())


@app.get("/api/dashboard")
def api_dashboard():
    return jsonify(dashboard(request.args.get("periodo", "todos")))


@app.get("/api/movimentacoes")
def api_movimentacoes():
    return jsonify(listar_movimentacoes())


@app.post("/api/vendas")
def api_vendas():
    return jsonify(registrar_venda(corpo_json())), 201


@app.post("/api/movimentacoes")
def api_registrar_movimentacao():
    return jsonify(registrar_movimentacao(corpo_json())), 201


# A tela (só a pasta "public" é pública; o banco e o servidor.py não)
@app.get("/")
def pagina_inicial():
    return send_from_directory(PUBLIC, "index.html")


@app.get("/<path:arquivo>")
def arquivos_da_tela(arquivo):
    return send_from_directory(PUBLIC, arquivo)


# ===============================================================
# 4. ERROS: sempre respondem em JSON, sem expor detalhes internos
# ===============================================================

@app.errorhandler(ErroApi)
def tratar_erro_api(erro):
    return jsonify({"erro": erro.mensagem}), erro.status


@app.errorhandler(sqlite3.IntegrityError)
def tratar_integridade(erro):
    return jsonify(
        {"erro": "Não foi possível gravar: os dados não passaram nas regras do banco."}
    ), 409


@app.errorhandler(HTTPException)
def tratar_http(erro):
    mensagens = {
        404: "Não encontrado.",
        405: "Método não permitido.",
        413: "Pedido grande demais.",
    }
    return jsonify({"erro": mensagens.get(erro.code, erro.name)}), erro.code


@app.errorhandler(Exception)
def tratar_inesperado(erro):
    app.logger.exception("Erro inesperado")
    return jsonify({"erro": "Erro interno no servidor."}), 500


# ===============================================================
# 5. LIGAR O SERVIDOR
# ===============================================================

if __name__ == "__main__":
    criar_banco()
    print(f"\n GásControl rodando! Abra: http://localhost:{PORTA}")
    print(" Para desligar: Ctrl + C\n")
    # host 127.0.0.1 = só este computador acessa
    app.run(host="127.0.0.1", port=PORTA, debug=False)
