"use strict";

/* ==========================================
   GASCONTROL 4.0
   DASHBOARD + VENDAS + ESTOQUE
   Agora ligado ao banco de dados (servidor.py)
========================================== */

const CORES_PRODUTOS = {
    p13: "#1479ff",
    p45: "#00df85",
    agua: "#9333ea"
};

// Cores para produtos novos que ainda nao tem cor definida acima
const CORES_EXTRAS = ["#ff9d00", "#22d3ee", "#f43f5e", "#a3e635"];

const $ = id => document.getElementById(id);

function corDoProduto(id, posicao) {
    return Object.hasOwn(CORES_PRODUTOS, id)
        ? CORES_PRODUTOS[id]
        : CORES_EXTRAS[posicao % CORES_EXTRAS.length];
}

// Produtos que vieram do banco:
// { p13: { id, nome, preco, estoque, estoqueInicial }, ... }
let produtos = {};

/* ==========================================
   COMUNICACAO COM O SERVIDOR
========================================== */

async function api(caminho, opcoes = {}) {
    let resposta;

    try {
        resposta = await fetch(caminho, {
            ...opcoes,
            headers: { "Content-Type": "application/json" }
        });
    } catch (erro) {
        throw new Error(
            "Sem conexão com o servidor. " +
            "Verifique se o servidor.py está rodando."
        );
    }

    let corpo = null;

    try {
        corpo = await resposta.json();
    } catch (erro) {
        // resposta sem JSON
    }

    if (!resposta.ok) {
        throw new Error(
            (corpo && corpo.erro) ||
            `Erro ${resposta.status} no servidor.`
        );
    }

    return corpo;
}

function mostrarConexao(conectado, mensagem) {
    const aviso = $("avisoServidor");
    const ponto = document.querySelector(".status-dot");
    const texto = $("statusTexto");

    if (aviso) {
        aviso.textContent = mensagem || "";
        aviso.hidden = conectado;
    }

    if (ponto) {
        ponto.style.backgroundColor = conectado ? "" : "#ef4444";
    }

    if (texto) {
        texto.textContent = conectado
            ? "Depósito Central • Conectado"
            : "Problema com o servidor";
    }
}

function tratarErro(erro) {
    console.error(erro);
    mostrarConexao(false, erro.message || "Erro inesperado.");
}

function guardarProdutos(lista) {
    produtos = {};

    for (const produto of lista) {
        produtos[produto.id] = produto;
    }

    preencherSelectsProdutos();
}

function preencherSelectsProdutos() {
    for (const idSelect of ["produto", "estoqueProduto"]) {
        const select = $(idSelect);

        if (!select) {
            continue;
        }

        const atual = select.value;
        select.replaceChildren();

        for (const produto of Object.values(produtos)) {
            const opcao = document.createElement("option");
            opcao.value = produto.id;
            opcao.textContent = produto.nome;
            select.appendChild(opcao);
        }

        if (Object.hasOwn(produtos, atual)) {
            select.value = atual;
        }
    }
}

/* ==========================================
   FORMATACAO
========================================== */

function formatarMoeda(valor) {
    return Number(valor).toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
    });
}

function formatarData(dataISO) {
    const data = new Date(dataISO);

    if (Number.isNaN(data.getTime())) {
        return "Data inválida";
    }

    return data.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
    });
}

function chaveDataLocal(data) {
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");

    return `${ano}-${mes}-${dia}`;
}

function adicionarCelula(linha, valor) {
    const celula = document.createElement("td");
    celula.textContent = String(valor ?? "");
    linha.appendChild(celula);
}

/* ==========================================
   CORRIGIR POSICAO DA PAGINA ESTOQUE
========================================== */

function corrigirPosicaoEstoque() {
    const app = document.querySelector(".app");
    const dashboard = document.querySelector(".content");
    const estoque = $("paginaEstoque");

    if (!app || !dashboard || !estoque) {
        console.error(
            "Não foi possível localizar o layout do Estoque."
        );
        return;
    }

    // Coloca o Estoque ao lado do Dashboard,
    // dentro da mesma estrutura principal.
    dashboard.insertAdjacentElement("afterend", estoque);

    // Garante que a página fique oculta inicialmente.
    estoque.hidden = true;

    // Aplica o posicionamento correto sem precisar
    // modificar o HTML ou acrescentar CSS.
    estoque.style.flex = "1";
    estoque.style.minWidth = "0";
    estoque.style.width = "auto";
    estoque.style.padding = "30px";

    // Garante que o atributo hidden seja respeitado.
    if (!$("gascontrol-estilo-navegacao")) {
        const estilo = document.createElement("style");
        estilo.id = "gascontrol-estilo-navegacao";

        estilo.textContent = `
            .content[hidden],
            .pagina-estoque[hidden] {
                display: none !important;
            }

            @media (max-width: 750px) {
                .pagina-estoque {
                    padding: 20px 15px !important;
                }
            }
        `;

        document.head.appendChild(estilo);
    }
}

corrigirPosicaoEstoque();

/* ==========================================
   NAVEGACAO DO MENU
========================================== */

function abrirPagina(nome) {
    if (!["dashboard", "estoque"].includes(nome)) {
        alert("Esta página será desenvolvida em breve!");
        return;
    }

    const dashboard = document.querySelector(".content");
    const estoque = $("paginaEstoque");

    dashboard.hidden = nome !== "dashboard";
    estoque.hidden = nome !== "estoque";

    document.querySelectorAll(".sidebar nav a")
        .forEach(link => {
            link.classList.toggle(
                "active",
                link.dataset.page === nome
            );
        });

    if (nome === "dashboard") {
        atualizarDashboard();
    } else {
        atualizarPaginaEstoque();
    }

    window.scrollTo(0, 0);
}

document.querySelectorAll(".sidebar nav a")
    .forEach(link => {
        link.addEventListener("click", evento => {
            evento.preventDefault();
            abrirPagina(link.dataset.page);
        });
    });

const botaoVoltar = $("voltarDashboard");

if (botaoVoltar) {
    botaoVoltar.addEventListener("click", () => {
        abrirPagina("dashboard");
    });
}

/* ==========================================
   NOVA VENDA - MODAL
========================================== */

const modalVenda = $("modalVenda");
const formVenda = $("formVenda");

function atualizarTotalVenda() {
    const produto = produtos[$("produto").value];
    const quantidade = Number($("quantidade").value);

    if (
        !produto ||
        !Number.isSafeInteger(quantidade) ||
        quantidade <= 0
    ) {
        $("valorTotal").textContent = formatarMoeda(0);
        return;
    }

    $("valorTotal").textContent = formatarMoeda(
        produto.preco * quantidade
    );
}

function abrirModalVenda() {
    formVenda.reset();
    $("quantidade").value = 1;
    $("mensagemVenda").textContent = "";

    atualizarTotalVenda();

    modalVenda.hidden = false;
    $("produto").focus();
}

function fecharModalVenda() {
    modalVenda.hidden = true;
    $("mensagemVenda").textContent = "";
}

$("novaVenda").addEventListener("click", abrirModalVenda);
$("fecharModal").addEventListener("click", fecharModalVenda);
$("cancelarVenda").addEventListener("click", fecharModalVenda);

$("produto").addEventListener("change", atualizarTotalVenda);
$("quantidade").addEventListener("input", atualizarTotalVenda);

modalVenda.addEventListener("click", evento => {
    if (evento.target === modalVenda) {
        fecharModalVenda();
    }
});

document.addEventListener("keydown", evento => {
    if (evento.key === "Escape" && !modalVenda.hidden) {
        fecharModalVenda();
    }
});

/* ==========================================
   REGISTRAR VENDA
   (a tela confere o básico; quem decide de
   verdade é o servidor, que valida tudo de novo)
========================================== */

formVenda.addEventListener("submit", async evento => {
    evento.preventDefault();

    const mensagem = $("mensagemVenda");
    mensagem.textContent = "";

    const produtoId = $("produto").value;
    const produto = produtos[produtoId];

    const quantidade = Number($("quantidade").value);
    const pagamento = $("pagamento").value;
    const cliente = $("cliente").value.trim();

    if (!produto) {
        mensagem.textContent =
            "Produto inválido. Verifique a conexão com o servidor.";
        return;
    }

    if (!Number.isSafeInteger(quantidade) || quantidade <= 0) {
        mensagem.textContent =
            "Informe uma quantidade inteira válida.";
        return;
    }

    if (!["Pix", "Dinheiro", "Cartão"].includes(pagamento)) {
        mensagem.textContent = "Pagamento inválido.";
        return;
    }

    // Desliga o botão enquanto envia (evita clique duplo = venda dobrada)
    const botao = formVenda.querySelector('button[type="submit"]');
    botao.disabled = true;

    let venda;

    try {
        venda = await api("/api/vendas", {
            method: "POST",
            body: JSON.stringify({
                produtoId,
                quantidade,
                pagamento,
                cliente
            })
        });
    } catch (erro) {
        mensagem.textContent = erro.message;
        return;
    } finally {
        botao.disabled = false;
    }

    fecharModalVenda();
    await atualizarDashboard();

    alert(
        `Venda #${venda.id} registrada!\n` +
        `Produto: ${venda.produtoNome}\n` +
        `Quantidade: ${venda.quantidade}\n` +
        `Total: ${formatarMoeda(venda.total)}`
    );
});

/* ==========================================
   INDICADORES DO DASHBOARD
========================================== */

function atualizarIndicadores(indicadores) {
    $("faturamento").textContent =
        formatarMoeda(indicadores.faturamento);

    $("lucro").textContent =
        formatarMoeda(indicadores.lucro);

    $("totalVendas").textContent = indicadores.totalVendas;
    $("estoqueTotal").textContent = indicadores.estoqueTotal;

    $("produtosVendidos").textContent =
        indicadores.produtosVendidos;

    $("ticketMedio").textContent =
        formatarMoeda(indicadores.ticketMedio);

    $("margemLucro").textContent =
        Number(indicadores.margem).toFixed(1) + "%";
}

/* ==========================================
   TABELA DE VENDAS
========================================== */

function atualizarTabelaVendas(vendas) {
    const tabela = $("tabelaVendas");
    tabela.replaceChildren();

    if (!vendas.length) {
        const linha = document.createElement("tr");
        const celula = document.createElement("td");

        celula.colSpan = 6;
        celula.textContent =
            "Nenhuma venda registrada neste período.";

        linha.appendChild(celula);
        tabela.appendChild(linha);
        return;
    }

    for (const venda of vendas) {
        const linha = document.createElement("tr");

        adicionarCelula(linha, formatarData(venda.data));
        adicionarCelula(linha, venda.cliente);
        adicionarCelula(linha, venda.produtoNome);
        adicionarCelula(linha, venda.quantidade);
        adicionarCelula(linha, venda.pagamento);
        adicionarCelula(
            linha,
            formatarMoeda(Number(venda.total) || 0)
        );

        tabela.appendChild(linha);
    }
}

/* ==========================================
   ESTOQUE NO DASHBOARD
========================================== */

function atualizarEstoqueDashboard(estoque) {
    const lista = $("listaEstoque");
    lista.replaceChildren();

    for (const produto of estoque) {
        const item = document.createElement("div");
        item.className = "estoque-item";

        const info = document.createElement("div");
        info.className = "estoque-info";

        const nome = document.createElement("strong");
        nome.textContent = produto.nome;

        const quantidade = document.createElement("span");
        quantidade.textContent =
            `${produto.estoque} unidades`;

        info.append(nome, quantidade);

        const progresso = document.createElement("div");
        progresso.className = "progress";

        const barra = document.createElement("div");
        barra.className = "progress-bar";

        const base = produto.estoqueInicial || 1;

        const percentual =
            (produto.estoque / base) * 100;

        barra.style.width =
            Math.max(0, Math.min(100, percentual)) + "%";

        if (percentual <= 20) {
            barra.classList.add("low");
        }

        progresso.appendChild(barra);
        item.append(info, progresso);
        lista.appendChild(item);
    }
}

/* ==========================================
   GRAFICO CIRCULAR
========================================== */

let graficoProdutos = null;
let graficoFaturamento = null;

function atualizarGraficoProdutos(porProduto) {
    const valores = porProduto.map(
        item => Number(item.quantidade) || 0
    );

    const total = valores.reduce((a, b) => a + b, 0);

    const legenda = $("legendaProdutos");
    legenda.replaceChildren();

    porProduto.forEach((produto, posicao) => {
        const item = document.createElement("div");
        item.className = "legend-item";

        const nome = document.createElement("div");
        nome.className = "legend-name";

        const ponto = document.createElement("span");
        ponto.className = "legend-dot";
        ponto.style.backgroundColor =
            corDoProduto(produto.id, posicao);

        const texto = document.createElement("span");
        texto.textContent = produto.nome;

        nome.append(ponto, texto);

        const percentual = total
            ? (valores[posicao] / total) * 100
            : 0;

        const valor = document.createElement("strong");
        valor.textContent = percentual.toFixed(1) + "%";

        item.append(nome, valor);
        legenda.appendChild(item);
    });

    if (typeof Chart === "undefined") {
        return;
    }

    if (graficoProdutos) {
        graficoProdutos.destroy();
    }

    graficoProdutos = new Chart($("graficoProdutos"), {
        type: "doughnut",
        data: {
            labels: porProduto.map(produto => produto.nome),
            datasets: [{
                data: total
                    ? valores
                    : valores.map((_, i) => (i === 0 ? 1 : 0)),
                backgroundColor: total
                    ? porProduto.map(
                        (produto, i) => corDoProduto(produto.id, i)
                    )
                    : porProduto.map(() => "#193358"),
                borderWidth: 0,
                hoverOffset: 6
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: "73%",
            plugins: {
                legend: { display: false },
                tooltip: { enabled: total > 0 }
            }
        }
    });
}

/* ==========================================
   GRAFICO DE FATURAMENTO
========================================== */

function atualizarGraficoFaturamento(faturamentoPorDia) {
    if (typeof Chart === "undefined") {
        return;
    }

    // { "2026-11-06": 990, ... }  (vem pronto do banco)
    const totaisPorDia = {};

    for (const item of faturamentoPorDia) {
        totaisPorDia[item.dia] = Number(item.total) || 0;
    }

    const periodo = $("filtroPeriodo").value;
    const hoje = new Date();

    let datas = [];

    if (periodo === "todos") {
        datas = Object.keys(totaisPorDia)
            .sort()
            .map(chave => {
                const [ano, mes, dia] =
                    chave.split("-").map(Number);

                return new Date(ano, mes - 1, dia);
            });
    } else {
        const dias = periodo === "hoje"
            ? 1
            : periodo === "7dias"
                ? 7
                : 30;

        for (let i = dias - 1; i >= 0; i--) {
            datas.push(new Date(
                hoje.getFullYear(),
                hoje.getMonth(),
                hoje.getDate() - i
            ));
        }
    }

    if (!datas.length) {
        datas = [new Date(
            hoje.getFullYear(),
            hoje.getMonth(),
            hoje.getDate()
        )];
    }

    const labels = datas.map(data =>
        data.toLocaleDateString("pt-BR", {
            day: "2-digit",
            month: "2-digit"
        })
    );

    const valores = datas.map(data =>
        totaisPorDia[chaveDataLocal(data)] || 0
    );

    if (graficoFaturamento) {
        graficoFaturamento.destroy();
    }

    graficoFaturamento = new Chart($("graficoFaturamento"), {
        type: "line",
        data: {
            labels,
            datasets: [{
                label: "Faturamento",
                data: valores,
                borderColor: "#1479ff",
                backgroundColor: "rgba(20,121,255,0.12)",
                borderWidth: 3,
                fill: true,
                tension: 0.35,
                pointRadius: 4,
                pointBackgroundColor: "#1479ff"
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: contexto =>
                            formatarMoeda(contexto.parsed.y)
                    }
                }
            },
            scales: {
                x: {
                    ticks: { color: "#93a7c7" },
                    grid: { display: false }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        color: "#93a7c7",
                        callback: valor => "R$ " + valor
                    },
                    grid: {
                        color: "rgba(147,167,199,0.12)"
                    }
                }
            }
        }
    });
}

/* ==========================================
   ATUALIZAR DASHBOARD
   (uma ida ao servidor traz tudo da tela)
========================================== */

let versaoDashboard = 0;

async function atualizarDashboard() {
    // Se o filtro mudar enquanto espera a resposta,
    // a resposta antiga é ignorada
    const minhaVersao = ++versaoDashboard;
    const periodo = encodeURIComponent($("filtroPeriodo").value);

    try {
        const [listaProdutos, resumo] = await Promise.all([
            api("/api/produtos"),
            api(`/api/dashboard?periodo=${periodo}`)
        ]);

        if (minhaVersao !== versaoDashboard) {
            return;
        }

        guardarProdutos(listaProdutos);

        atualizarIndicadores(resumo.indicadores);
        atualizarTabelaVendas(resumo.ultimasVendas);
        atualizarEstoqueDashboard(resumo.estoque);
        atualizarGraficoProdutos(resumo.porProduto);
        atualizarGraficoFaturamento(resumo.faturamentoPorDia);

        mostrarConexao(true);
    } catch (erro) {
        if (minhaVersao === versaoDashboard) {
            tratarErro(erro);
        }
    }
}

$("filtroPeriodo").addEventListener(
    "change",
    atualizarDashboard
);

/* ==========================================
   PAGINA DE ESTOQUE
========================================== */

async function atualizarPaginaEstoque() {
    const resumo = $("estoqueResumo");

    if (!resumo) {
        console.error("Resumo do estoque não encontrado.");
        return;
    }

    try {
        const [listaProdutos, movimentacoes] = await Promise.all([
            api("/api/produtos"),
            api("/api/movimentacoes")
        ]);

        guardarProdutos(listaProdutos);

        resumo.replaceChildren();

        for (const produto of listaProdutos) {
            const card = document.createElement("div");
            card.className = "estoque-resumo-card";

            const nome = document.createElement("span");
            nome.textContent = produto.nome;

            const quantidade = document.createElement("h2");
            quantidade.textContent = produto.estoque;

            const descricao = document.createElement("small");
            descricao.textContent = "Unidades disponíveis";

            card.append(nome, quantidade, descricao);
            resumo.appendChild(card);
        }

        atualizarHistoricoEstoque(movimentacoes);

        mostrarConexao(true);
    } catch (erro) {
        tratarErro(erro);
    }
}

/* ==========================================
   HISTORICO DE ESTOQUE
========================================== */

function atualizarHistoricoEstoque(movimentacoes) {
    const tabela = $("historicoEstoque");

    if (!tabela) {
        return;
    }

    tabela.replaceChildren();

    if (!movimentacoes.length) {
        const linha = document.createElement("tr");
        const celula = document.createElement("td");

        celula.colSpan = 5;
        celula.textContent =
            "Nenhuma movimentação registrada.";

        linha.appendChild(celula);
        tabela.appendChild(linha);
        return;
    }

    for (const movimento of movimentacoes) {
        const linha = document.createElement("tr");

        adicionarCelula(
            linha,
            formatarData(movimento.data)
        );

        adicionarCelula(linha, movimento.produtoNome);

        adicionarCelula(
            linha,
            movimento.tipo === "entrada"
                ? "Entrada"
                : "Saída"
        );

        adicionarCelula(linha, movimento.quantidade);
        adicionarCelula(linha, movimento.motivo);

        tabela.appendChild(linha);
    }
}

/* ==========================================
   ENTRADA E SAIDA DE ESTOQUE
========================================== */

const formEstoque = $("formEstoque");

if (formEstoque) {
    formEstoque.addEventListener("submit", async evento => {
        evento.preventDefault();

        const produtoId = $("estoqueProduto").value;
        const tipo = $("estoqueTipo").value;

        const quantidade = Number(
            $("estoqueQuantidade").value
        );

        const motivo = $("estoqueMotivo").value.trim();
        const mensagem = $("estoqueMensagem");

        mensagem.textContent = "";
        mensagem.style.color = "#ff6b6b";

        if (
            !produtos[produtoId] ||
            !["entrada", "saida"].includes(tipo)
        ) {
            mensagem.textContent =
                "Produto ou movimentação inválida.";
            return;
        }

        if (
            !Number.isSafeInteger(quantidade) ||
            quantidade <= 0
        ) {
            mensagem.textContent =
                "Informe uma quantidade inteira válida.";
            return;
        }

        if (!motivo) {
            mensagem.textContent =
                "Informe o motivo da movimentação.";
            return;
        }

        const botao = formEstoque.querySelector(
            'button[type="submit"]'
        );
        botao.disabled = true;

        try {
            await api("/api/movimentacoes", {
                method: "POST",
                body: JSON.stringify({
                    produtoId,
                    tipo,
                    quantidade,
                    motivo
                })
            });
        } catch (erro) {
            mensagem.textContent = erro.message;
            return;
        } finally {
            botao.disabled = false;
        }

        formEstoque.reset();

        await atualizarPaginaEstoque();

        mensagem.style.color = "#00df85";
        mensagem.textContent =
            "Movimentação registrada com sucesso!";
    });
}

/* ==========================================
   INICIAR SISTEMA
========================================== */

atualizarDashboard();

console.log("GásControl 4.0 iniciado com sucesso!");
