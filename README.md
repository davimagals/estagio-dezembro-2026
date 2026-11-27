# Calculadora de conclusão do estágio — 300 horas

Página estática para o estudante acompanhar a carga horária e estimar a data em que completará 300 horas. O projeto não possui servidor de aplicação nem banco de dados: a lista de estudantes e as regras ficam em JSON na pasta `data/`, enquanto os registros individuais são gravados no `localStorage` do navegador.

## Estrutura

```text
controle-estagio/
├── index.html
├── css/
│   └── style.css
├── js/
│   └── app.js
├── data/
│   ├── alunos.json
│   └── disponibilidade.json
└── README.md
```

## Atualização das horas de agosto a outubro e pendência de novembro

Os valores de agosto, setembro e outubro dos 35 estudantes foram importados da planilha fornecida. O campo `2026-11` permanece como `null`, pois os totais de novembro ainda não foram informados. Quando estiverem disponíveis, preencha esse campo no arquivo `data/alunos.json`. Os valores devem ser números em horas; por exemplo:

```json
"horasMeses": {
  "2026-08": 72,
  "2026-09": 68.5,
  "2026-10": 74,
  "2026-11": 51
}
```

Não coloque o sufixo `h` nem use minutos no formato `hh:mm`; informe apenas um número. Enquanto novembro estiver como `null`, a ferramenta exibirá esse mês como pendente e não calculará uma data final, para não apresentar uma previsão enganosa. O identificador (`id`) de cada estudante deve permanecer único e estável, pois é usado para separar os registros no navegador.

## Ajustar os dias e turnos disponíveis

Edite `data/disponibilidade.json`:

- `periodo.inicio` e `periodo.fim`: datas inicial e final do calendário, no formato `AAAA-MM-DD`. A configuração atual exibe somente dezembro de 2026 (01/12 a 31/12).
- `diasDisponiveisSemana`: dias em que os turnos podem ser registrados. Use `0` para domingo, `1` segunda, ..., `6` sábado. A configuração inicial permite segunda a sábado.
- `diasConsideradosNaPrevisao`: dias usados na projeção automática. A configuração inicial é segunda a sexta (`[1, 2, 3, 4, 5]`); sábado não é projetado.
- `turnosDisponiveis`: turnos que aparecem no calendário (`manha`, `tarde` ou ambos).
- `turnos.<turno>.horasEstimadas`: horas consideradas para um turno futuro ainda não preenchido. Inicialmente são 4 horas por turno.
- `turnos.<turno>.maxHoras`: limite permitido por turno. Inicialmente, 5 horas.
- `regras`: meta de 300 horas, máximo de 8 horas por dia e 40 horas por semana.
- `datasIndisponiveis`: datas sem nenhum turno, por exemplo `"2026-12-08"`.
- `substituicoesPorData`: permite definir os turnos disponíveis em uma data específica. Exemplo: `{"data":"2026-12-12","turnos":["manha"]}`.

Exemplo de bloqueio e exceção:

```json
"datasIndisponiveis": ["2026-12-08"],
"substituicoesPorData": [
  { "data": "2026-12-12", "turnos": ["manha"] }
]
```

As substituições por data prevalecem sobre o padrão semanal. Datas em `datasIndisponiveis` ficam bloqueadas mesmo que exista uma substituição.

## Regras de cálculo implementadas

1. A carga anterior é a soma dos valores informados em agosto, setembro, outubro e novembro.
2. Um turno marcado como **Estagiei** só conta depois que entrada e saída forem preenchidas corretamente.
3. Cada turno pode ter até 5 horas; manhã e tarde somadas podem ter até 8 horas no dia.
4. Os registros de segunda a domingo são somados para verificar o teto semanal de 40 horas. A semana é considerada de segunda a domingo.
5. Para turnos futuros ainda não registrados, a previsão considera as horas de `horasEstimadas` de cada turno disponível apenas nos dias definidos em `diasConsideradosNaPrevisao` (segunda a sexta na configuração inicial).
6. Um turno marcado como **Não estagiei** não entra na projeção. Sábados podem receber registros reais, mas não acrescentam horas à previsão automática.
7. A data prevista é o primeiro dia em que a soma histórica, os registros reais e a projeção alcançam 300 horas. Se o calendário configurado terminar antes disso, a ferramenta informa que a meta não foi alcançada no período disponível.
8. Registros inválidos ou acima dos limites impedem a exibição da previsão até serem corrigidos.

## Como executar localmente

Como a página carrega JSON com `fetch`, ela deve ser aberta por HTTP/HTTPS, e não diretamente por `file://`.

Com Python instalado, dentro da pasta do projeto execute:

```bash
python -m http.server 8000
```

Depois abra `http://localhost:8000` no navegador. Também funciona com a extensão Live Server do VS Code ou hospedagem estática, como GitHub Pages.

## Salvamento dos registros

Cada estudante possui uma chave própria no `localStorage` do navegador. Ao selecionar um turno e alterar seu status ou horários, a ferramenta salva automaticamente. Por isso, o estudante deve usar sempre o mesmo navegador e o mesmo aparelho. Os registros não são enviados para a escola, não são compartilhados entre navegadores e não possuem cópia de segurança automática. Limpar os dados do site no navegador pode removê-los.

> Como a aplicação é estática e não exige login, a seleção do nome não é uma autenticação. Qualquer pessoa com acesso à página pode selecionar outro estudante naquele mesmo navegador. A separação dos dados é feita apenas por identificador no armazenamento local.
