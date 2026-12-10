# 🔥 GásControl

Sistema web de **gestão de vendas e estoque** para um depósito de gás e água mineral.
Registra vendas, controla o estoque e mostra um painel com faturamento, lucro e gráficos.

![Dashboard](docs/dashboard.png)

## ✨ Funcionalidades

- **Dashboard** com faturamento, lucro bruto, ticket médio, margem e filtro por período (hoje, 7 dias, 30 dias, tudo)
- **Gráficos** de vendas por produto e faturamento por dia
- **Registro de vendas** com cliente, forma de pagamento (Pix, Dinheiro, Cartão) e cálculo do total
- **Controle de estoque**: entradas e saídas com motivo e histórico de movimentações
- **Bloqueio de venda sem estoque**: o sistema não deixa vender mais do que tem

| Nova venda | Controle de estoque |
|---|---|
| ![Nova venda](docs/nova-venda.png) | ![Estoque](docs/estoque.png) |

## 🛠️ Tecnologias

- **Back-end:** Python + Flask (API REST em JSON)
- **Banco de dados:** SQLite (SQL puro, com chaves estrangeiras, `CHECK` e índices)
- **Front-end:** HTML, CSS e JavaScript
- **Gráficos:** Chart.js

## 🔒 Boas práticas aplicadas

- **Transações (BEGIN / COMMIT / ROLLBACK):** a venda e a baixa no estoque acontecem juntas; se algo falhar, nada é gravado pela metade
- **Consultas parametrizadas** (`?`) em todo o SQL, o que evita SQL Injection
- **Preço e custo vêm do banco**, nunca do navegador, então ninguém altera o valor da venda pela tela
- **Validação dos dados** no servidor (quantidade, pagamento, produto)
- **Erros tratados** sem expor detalhes internos do sistema
- O **custo dos produtos não é enviado** para o navegador (menor privilégio)

## ▶️ Como rodar

Pré-requisito: [Python 3](https://www.python.org/downloads/) instalado.

```bash
# 1. Clone o repositório
git clone https://github.com/davikart46-spec/gascontrol.git
cd gascontrol

# 2. Instale as dependências (só na primeira vez)
pip install -r requirements.txt

# 3. Rode o servidor
python servidor.py
```

Depois abra no navegador: **http://localhost:8000**

> O banco (`gascontrol.db`) é criado sozinho na primeira execução, já com os produtos iniciais.

## 📁 Estrutura

```
gascontrol/
├── servidor.py        # back-end: API, regras e banco de dados
├── requirements.txt
└── public/            # front-end (a tela)
    ├── index.html
    ├── style.css
    └── script.js
```

## 🚧 Próximos passos

- Páginas de clientes, produtos e relatórios
- Login de usuário
- Exportar relatórios em PDF/Excel

---

Feito por **Davi Alves**, estudante de Engenharia de Software · [LinkedIn](https://www.linkedin.com/in/davi-alves-196459268/)
