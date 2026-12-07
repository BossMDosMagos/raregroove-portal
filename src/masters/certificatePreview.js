import { jsPDF } from 'jspdf';
import { formatCpfCnpj } from './cadastro';

/**
 * Pré-visualização do modelo de certificado para o Dono/Admin.
 * OPDF definitivo é gerado no webhook (master-certificate); aqui o dono
 * apenas inspeciona o layout com dados de exemplo.
 */
export function downloadCertificatePreview({ profile, track }) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  const left = 16;
  let y = 24;

  const heading = (text) => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(184, 142, 32);
    pdf.text(text, left, y);
    y += 7;
  };
  const line = (label, value, size = 9) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(size);
    pdf.setTextColor(20, 20, 20);
    const text = `${label}: ${value == null || value === '' ? '—' : value}`;
    const wrapped = pdf.splitTextToSize(text, W - left * 2);
    wrapped.forEach((part) => {
      if (y > 275) { pdf.addPage(); y = 24; }
      pdf.text(part, left, y);
      y += size * 0.48;
    });
    y += 1.5;
  };
  const paragraph = (text) => {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(20, 20, 20);
    const wrapped = pdf.splitTextToSize(text, W - left * 2);
    wrapped.forEach((part) => {
      if (y > 275) { pdf.addPage(); y = 24; }
      pdf.text(part, left, y);
      y += 4.6;
    });
    y += 2;
  };

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(17);
  pdf.setTextColor(184, 142, 32);
  pdf.text('MODELO — CERTIFICADO E TERMO DE LICENCIAMENTO', left, y);
  y += 10;
  pdf.setFontSize(9);
  pdf.setTextColor(110, 110, 110);
  pdf.text('MasterOn Studio · Gravações Master Únicas (pré-visualização)', left, y);
  y += 10;

  heading('1. IDENTIFICAÇÃO DO PEDIDO E AUTENTICIDADE');
  line('Número do pedido / protocolo', 'MON-PREVIEW-0000');
  line('Data e hora da emissão', new Date().toLocaleString('pt-BR'));
  line('Código de autenticidade (SHA-256)', 'gerado automaticamente a cada pedido (64 caracteres)');
  line('Valor pago', 'R$ 49,90 (exemplo)');
  line('Modalidade', 'Licença de Uso Não Exclusiva (exemplo)');

  heading('2. LICENCIANTE (TITULAR DO FONOGRAMA)');
  line('Nome completo / razão social', profile?.full_name || 'Josemyr da Silva Olegário');
  line('CPF / CNPJ', formatCpfCnpj(profile?.cpf_cnpj || '93125224772'));
  line('E-mail de contato', profile?.email || 'raregroovecdseswapsafe@gmail.com');
  line('URL do MasterOn Studio', window.location.origin + '/masters');

  heading('3. LICENCIADO (ADQUIRENTE)');
  line('Nome completo / razão social', 'ADQUIRENTE DE DEMONSTRAÇÃO');
  line('CPF / CNPJ', '000.000.000-00');
  line('E-mail', 'contato@exemplo.com');
  line('Aceite eletrônico — IP', 'coletado no checkout');
  line('Aceite eletrônico — data/hora', 'registrada no ato da compra');

  heading('4. OBRA / FONOGRAMA');
  line('Título da obra', track?.title || 'Obra de demonstração');
  line('Gênero', track?.genero || 'Instrumental');
  line('Ano', String(track?.ano || new Date().getFullYear()));
  line('Duração', track?.duracao || '03:42');
  line('Código interno / ISRC', 'MON-XXXXXXXX');
  line('Autoria da letra', `Autoral do licenciante, ${profile?.full_name || 'Josemyr da Silva Olegário'}`);
  paragraph('Declaração: o fonograma e o arranjo foram gerados com apoio de Inteligência Artificial (Plataforma Suno), sendo esta gravação master única e irrepetível.');

  heading('5. ESCOPO DA LICENÇA');
  paragraph('Licença não exclusiva: o licenciado pode explorar o fonograma em produção própria, com crédito ao licenciante. A obra continua disponível para licenciamento a terceiros.');
  line('Território', 'Brasil e territórios digitais worldwide (internet)');
  line('Vigência', '5 (cinco) anos, a partir da emissão (exclusiva: indeterminada)');
  paragraph('Usos autorizados: sincronização em vídeos, trilhas, podcasts, redes sociais, streaming e performances públicas, nos termos da modalidade contratada.');
  paragraph('Vedações: é proibido registrar o fonograma em Content ID, ECAD ou sistemas similares em nome do licenciado como autor/titular original, e revender o arquivo master de forma isolada.');

  heading('6. VALIDADE JURÍDICA ELETRÔNICA');
  paragraph('O presente instrumento é celebrado por meio eletrônico, com aceite registrado por IP e data/hora, nos termos da Medida Provisória nº 2.200-2/2001 e do art. 784, § 4º, do Código de Processo Civil, dispensando assinatura manuscrita.');
  paragraph('As partes declaram ciência e concordância com este termo. Código de autenticidade gerado no pedido.');
  line('Licenciante', `${profile?.full_name || 'Josemyr da Silva Olegário'} — ${formatCpfCnpj(profile?.cpf_cnpj || '93125224772')}`);
  line('Licenciado', 'ADQUIRENTE DE DEMONSTRAÇÃO — 000.000.000-00');
  line('Versão do termo', 'v1 · Emitido eletronicamente pelo MasterOn Studio');

  pdf.save('modelo-certificado-masteron.pdf');
}
