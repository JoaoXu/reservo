"""Writes the redesign's test businesses (clients/fixtures/*.json): fictional,
marked as demonstrations, each built to stress different content. Photos are
the demos' licensed photos (clients/CREDITS.md). Re-run after editing:
    python3 scripts/make-fixtures.py
Apply locally with: node scripts/seed-demo.ts --fixtures (see REDESIGN_PLAN.md).
"""
import json, os

ROOT = os.path.join(os.path.dirname(__file__), '..', 'clients', 'fixtures')
os.makedirs(ROOT, exist_ok=True)

WEEK = {'tue': ['10:00-19:00'], 'wed': ['10:00-19:00'], 'thu': ['10:00-19:00'], 'fri': ['10:00-19:00'], 'sat': ['09:00-14:00']}
BOOKING = {'slot_interval_min': 15, 'min_lead_hours': 2, 'max_advance_days': 45, 'cancel_window_hours': 24}
MOCK = {'mode': 'deposit', 'deposit_percent': 30, 'pay_at_studio_allowed': True, 'provider': 'mock'}

def svc(cat, name, dur, price, desc='', cat_en='', name_en='', desc_en=''):
    s = {'category': cat, 'name_pt': name, 'duration_min': dur, 'buffer_min': 5, 'price_eur': price}
    if cat_en: s['category_en'] = cat_en
    if name_en: s['name_en'] = name_en
    if desc: s['description_pt'] = desc
    if desc_en: s['description_en'] = desc_en
    return s

def write(name, data):
    with open(os.path.join(ROOT, f'{name}.json'), 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write('\n')

# 1. A nail technician working from home: no photos, no logo, no address, one person, no reviews.
write('unhas-da-rita', {
    'slug': 'unhas-da-rita', 'name': 'Unhas da Rita', 'business_type': 'nails', 'status': 'demo',
    'default_locale': 'pt', 'timezone': 'Europe/Lisbon',
    'owner': {'email': 'rita@fixtures.example', 'name': 'Rita Gomes', 'password': 'fixture-rita-2026'},
    'notify_owner_email': 'rita@fixtures.example', 'booking': BOOKING, 'payments': MOCK,
    'site': {
        'direction': 'minimal', 'look': {'palette': 'cinza', 'font': 'schibsted'},
        'content': {'city': 'Braga', 'phone': '+351 912 000 301', 'whatsapp': '+351912000301', 'instagram': '@unhasdarita', 'legal_name': 'Rita Gomes (demonstração)'},
        'pages': [{'sections': [
            {'type': 'hero', 'variant': 'text', 'data': {'headline_pt': 'Unhas da Rita', 'intro_pt': 'Manicure, gel e nail art em casa, em Braga. Com hora marcada, sem pressas.', 'openings': True}},
            {'type': 'services', 'variant': 'list', 'data': {}},
            {'type': 'team', 'variant': 'list', 'data': {}},
            {'type': 'faq', 'variant': 'accordion', 'data': {'items': [
                {'q_pt': 'Onde é?', 'a_pt': 'Em casa, no centro de Braga. A morada é enviada com a confirmação da marcação.'},
                {'q_pt': 'Posso levar o meu verniz?', 'a_pt': 'Pode, claro.'}]}},
            {'type': 'hours_location', 'variant': 'compact', 'data': {}},
        ]}],
    },
    'services': [
        svc('Mãos', 'Manicure simples', 30, 10), svc('Mãos', 'Verniz gel', 45, 18, 'Dura duas a três semanas.'),
        svc('Mãos', 'Gel com nail art simples', 60, 24), svc('Mãos', 'Remoção de gel', 20, 6),
        svc('Extensões', 'Extensões de gel', 90, 35, 'Forma e comprimento à escolha.'), svc('Extensões', 'Manutenção de extensões', 75, 28),
        svc('Pés', 'Pedicure simples', 40, 15), svc('Pés', 'Pedicure com verniz gel', 60, 22), svc('Pés', 'Spa dos pés', 50, 20, 'Esfoliação, massagem e hidratação.'),
    ],
    'staff': [{'name': 'Rita Gomes', 'title_pt': 'Manicure e nail artist', 'bio_pt': 'Faço unhas há seis anos, primeiro num salão, agora em casa, com tempo para cada cliente.', 'services': 'all', 'hours': WEEK}],
})

# 2. A beauty studio with a big menu: 52 services with long Portuguese names, 6 categories, 5 staff, no English.
cats = {
    'Rosto': [('Limpeza de pele profunda com extração e máscara calmante', 75, 55), ('Limpeza de pele express', 40, 30), ('Tratamento de hidratação intensiva com ácido hialurónico', 60, 50), ('Peeling químico suave para manchas e textura', 45, 60), ('Microdermoabrasão com ponta de diamante', 45, 45), ('Tratamento antienvelhecimento com radiofrequência facial', 60, 70), ('Massagem facial lifting japonesa (Kobido)', 50, 48), ('Tratamento para pele oleosa e acneica', 60, 50), ('Máscara de colagénio e LED', 30, 28)],
    'Sobrancelhas e pestanas': [('Design de sobrancelhas com linha', 20, 12), ('Design de sobrancelhas com cera', 20, 10), ('Laminação de sobrancelhas com coloração', 45, 35), ('Henna de sobrancelhas', 30, 18), ('Lifting de pestanas com queratina', 60, 40), ('Coloração de pestanas', 20, 12), ('Extensões de pestanas fio a fio (aplicação completa)', 120, 70), ('Manutenção de extensões de pestanas até três semanas', 75, 40), ('Extensões de pestanas volume russo', 150, 90)],
    'Depilação': [('Depilação a cera, buço', 10, 6), ('Depilação a cera, axilas', 15, 8), ('Depilação a cera, meia perna', 25, 14), ('Depilação a cera, perna inteira', 40, 22), ('Depilação a cera, virilha clássica', 20, 12), ('Depilação a cera, virilha completa', 30, 18), ('Depilação a cera, braços', 20, 12), ('Depilação a linha, rosto completo', 25, 15), ('Pack perna inteira, axilas e virilha completa', 75, 45)],
    'Mãos e pés': [('Manicure com verniz normal', 30, 12), ('Manicure com verniz gel e preparação de cutículas', 50, 20), ('Remoção de gel com tratamento fortalecedor', 30, 10), ('Pedicure clássica com verniz normal', 45, 18), ('Pedicure com verniz gel', 60, 25), ('Pedicure medicinal para calosidades', 60, 32), ('Tratamento de parafina para mãos', 20, 10), ('Spa de pés com esfoliação e máscara', 50, 28)],
    'Corpo': [('Massagem de relaxamento corpo inteiro', 60, 45), ('Massagem de relaxamento com pedras quentes', 75, 58), ('Drenagem linfática manual', 60, 50), ('Massagem modeladora para a celulite', 50, 45), ('Esfoliação corporal com óleos essenciais', 40, 35), ('Envolvimento corporal de argila detox', 60, 50), ('Pressoterapia', 40, 25), ('Massagem de costas, pescoço e ombros', 30, 28), ('Ritual de corpo completo: esfoliação, envolvimento e massagem', 120, 95)],
    'Maquilhagem': [('Maquilhagem social de dia', 45, 35), ('Maquilhagem de noite e eventos', 60, 45), ('Maquilhagem de noiva com prova', 120, 150), ('Aula de automaquilhagem individual', 90, 60), ('Maquilhagem de convidada de casamento', 60, 50), ('Aplicação de pestanas postiças em fita', 15, 10), ('Maquilhagem para fotografia', 60, 55), ('Maquilhagem express para o dia a dia', 30, 25)],
}
services = [svc(cat, n, d, p) for cat, rows in cats.items() for (n, d, p) in rows]
assert len(services) == 52, len(services)
team = ['Joana Martins', 'Beatriz Costa', 'Sara Pires', 'Inês Moura', 'Catarina Leal']
write('estudio-bela', {
    'slug': 'estudio-bela', 'name': 'Estúdio Bela Coimbra', 'business_type': 'beauty', 'status': 'demo',
    'default_locale': 'pt', 'timezone': 'Europe/Lisbon',
    'owner': {'email': 'bela@fixtures.example', 'name': 'Joana Martins', 'password': 'fixture-bela-2026'},
    'notify_owner_email': 'bela@fixtures.example', 'booking': BOOKING, 'payments': MOCK,
    'site': {
        'direction': 'soft', 'look': {'palette': 'coral', 'font': 'jost'},
        'content': {'address': 'Avenida Sá da Bandeira 77, Coimbra', 'postal_code': '3000-351', 'city': 'Coimbra', 'phone': '+351 239 000 402', 'whatsapp': '+351930000402', 'email': 'ola@bela.example', 'legal_name': 'Estúdio Bela, Lda. (demonstração)'},
        'pages': [{'sections': [
            {'type': 'hero', 'variant': 'split', 'data': {'headline_pt': 'Rosto, corpo, pestanas e unhas, num só sítio.', 'intro_pt': 'Cinco esteticistas e mais de cinquenta tratamentos, no centro de Coimbra.', 'openings': True}},
            {'type': 'services', 'variant': 'list', 'data': {}},
            {'type': 'team', 'variant': 'grid', 'data': {}},
            {'type': 'gallery', 'variant': 'masonry', 'data': {'photos': [{'file': 'esmalte/brilho.jpg'}, {'file': 'esmalte/natural.jpg'}, {'file': 'mare/oleos.jpg'}]}},
            {'type': 'hours_location', 'variant': 'columns', 'data': {}},
            {'type': 'cta', 'variant': 'centred', 'data': {'title_pt': 'Marque o seu tratamento', 'text_pt': 'Escolha o tratamento, a esteticista e a hora.'}},
        ]}],
    },
    'services': services,
    'staff': [{'name': n, 'title_pt': t, 'services': 'all', 'hours': WEEK} for n, t in zip(team, ['Diretora, rosto e corpo', 'Pestanas e sobrancelhas', 'Unhas', 'Depilação e corpo', 'Maquilhagem'])],
})

# 3. A hair salon in Lisbon with good photos, in the editorial direction.
write('atelier-cabelo', {
    'slug': 'atelier-cabelo', 'name': 'Atelier do Cabelo', 'business_type': 'salon', 'status': 'demo',
    'default_locale': 'pt', 'timezone': 'Europe/Lisbon',
    'owner': {'email': 'atelier@fixtures.example', 'name': 'Marta Reis', 'password': 'fixture-atelier-2026'},
    'notify_owner_email': 'atelier@fixtures.example', 'booking': BOOKING, 'payments': MOCK,
    'site': {
        'direction': 'editorial', 'look': {'palette': 'vinho', 'font': 'instrument'},
        'content': {'address': 'Rua da Rosa 120, Bairro Alto', 'postal_code': '1200-389', 'city': 'Lisboa', 'phone': '+351 210 000 503', 'whatsapp': '+351930000503', 'email': 'ola@atelier.example', 'instagram': '@atelierdocabelo', 'legal_name': 'Atelier do Cabelo, Lda. (demonstração)'},
        'pages': [{'sections': [
            {'type': 'hero', 'variant': 'editorial', 'data': {'headline_pt': 'Cortes que crescem bem.', 'headline_en': 'Cuts that grow out well.', 'intro_pt': 'Corte, cor e cuidado no Bairro Alto, com tempo para conversar sobre o que quer.', 'intro_en': 'Cut, colour and care in Bairro Alto, with time to talk about what you want.', 'photo': 'fixtures/atelier/penteado.jpg', 'openings': False}},
            {'type': 'about', 'variant': 'photo_right', 'data': {'body_pt': 'Abrimos em 2018 num primeiro andar com janelas altas. Cada marcação começa com dez minutos de conversa, antes da tesoura.', 'body_en': 'We opened in 2018 on a first floor with tall windows. Every booking starts with ten minutes of talking, before the scissors.', 'photo': 'fixtures/atelier/sala.jpg'}},
            {'type': 'services', 'variant': 'list', 'data': {}},
            {'type': 'team', 'variant': 'grid', 'data': {}},
            {'type': 'gallery', 'variant': 'grid', 'data': {'photos': [{'file': 'fixtures/atelier/brushing.jpg'}, {'file': 'fixtures/atelier/lavagem.jpg'}, {'file': 'fixtures/atelier/espaco.jpg'}, {'file': 'fixtures/atelier/ondas.jpg'}, {'file': 'fixtures/atelier/ferramentas.jpg'}]}},
            {'type': 'hours_location', 'variant': 'columns', 'data': {}},
            {'type': 'cta', 'variant': 'split', 'data': {'title_pt': 'Marque o seu próximo corte', 'title_en': 'Book your next cut'}},
        ]}],
    },
    'services': [
        svc('Corte', 'Corte feminino com secagem', 60, 38, cat_en='Cut', name_en='Women’s cut and blow-dry'), svc('Corte', 'Corte masculino', 30, 20, cat_en='Cut', name_en='Men’s cut'),
        svc('Corte', 'Corte de franja', 15, 8, cat_en='Cut', name_en='Fringe trim'), svc('Corte', 'Corte criança até 10 anos', 30, 15, cat_en='Cut', name_en='Children’s cut (up to 10)'),
        svc('Cor', 'Coloração de raiz', 90, 45, cat_en='Colour', name_en='Root colour'), svc('Cor', 'Coloração completa', 120, 60, cat_en='Colour', name_en='Full colour'),
        svc('Cor', 'Madeixas balayage', 180, 110, 'Inclui tonalização e secagem.', 'Colour', 'Balayage highlights', 'Includes toning and blow-dry.'), svc('Cor', 'Tonalização', 45, 30, cat_en='Colour', name_en='Toning'),
        svc('Tratamentos', 'Tratamento de hidratação profunda', 45, 35, cat_en='Treatments', name_en='Deep conditioning'), svc('Tratamentos', 'Alisamento de queratina', 180, 150, cat_en='Treatments', name_en='Keratin smoothing'),
        svc('Penteados', 'Brushing', 45, 22, cat_en='Styling', name_en='Blow-dry'), svc('Penteados', 'Penteado de cerimónia', 75, 55, cat_en='Styling', name_en='Occasion styling'),
    ],
    'staff': [
        {'name': 'Marta Reis', 'title_pt': 'Fundadora, corte e cor', 'title_en': 'Founder, cut and colour', 'services': 'all', 'hours': WEEK},
        {'name': 'Tiago Alves', 'title_pt': 'Corte masculino', 'title_en': 'Men’s cuts', 'services': 'all', 'hours': WEEK},
        {'name': 'Leonor Faria', 'title_pt': 'Cor e balayage', 'title_en': 'Colour and balayage', 'services': 'all', 'hours': WEEK},
        {'name': 'Nuno Vaz', 'title_pt': 'Penteados', 'title_en': 'Styling', 'services': 'all', 'hours': WEEK},
    ],
})
# --- The design families (site schema 3): one fictional business per family, for review. ---
def family_site(family, scheme, font_pair, content, sections, density='regular', focal=None):
    site = {'family': family, 'look': {'scheme': scheme, 'fontPair': font_pair, 'density': density}, 'content': content, 'pages': [{'sections': sections}]}
    if focal: site['focal'] = focal
    return site

def sec(type_, variant='default', **data):
    return {'type': type_, 'variant': variant, 'data': data}

# 4. Éditorial: a hair salon in Lisbon.
write('casa-lume', {
    'slug': 'casa-lume', 'name': 'Casa Lume', 'business_type': 'salon', 'status': 'demo',
    'default_locale': 'pt', 'timezone': 'Europe/Lisbon',
    'owner': {'email': 'lume@fixtures.example', 'name': 'Helena Brandão', 'password': 'fixture-lume-2026'},
    'notify_owner_email': 'lume@fixtures.example', 'booking': BOOKING, 'payments': MOCK,
    'site': family_site('editorial', 'tinta', 'serif-instrument',
        {'address': 'Rua da Escola Politécnica 58, 1.º', 'postal_code': '1250-102', 'city': 'Lisboa', 'map_url': 'https://maps.google.com/?q=Rua+da+Escola+Politecnica+58+Lisboa',
         'phone': '+351 210 000 611', 'whatsapp': '+351930000611', 'email': 'ola@casalume.example', 'instagram': '@casalume', 'legal_name': 'Casa Lume, Lda. (demonstração)'},
        [
            sec('hero', 'photo', headline_pt='Cabelo com tempo.', headline_en='Hair, unhurried.',
                intro_pt='Corte e cor no Príncipe Real, num primeiro andar com luz de manhã. Uma pessoa por cadeira, sem pressas.',
                intro_en='Cut and colour in Príncipe Real, on a first floor with morning light. One person per chair, never rushed.',
                photo='fixtures/atelier/penteado.jpg', openings=False),
            sec('services', 'index', note_pt='Os preços incluem lavagem e secagem. A cor é confirmada na primeira conversa.', note_en='Prices include wash and blow-dry. Colour is confirmed when we first talk.'),
            sec('about', title_pt='A casa', title_en='The house',
                body_pt='Abrimos em 2019 num primeiro andar da Escola Politécnica, com três cadeiras e janelas altas.\n\nCada marcação começa com dez minutos de conversa: o que quer, como vive o seu cabelo, quanto tempo tem de manhã. Só depois pegamos na tesoura.',
                body_en='We opened in 2019 on a first floor on Escola Politécnica, with three chairs and tall windows.\n\nEvery booking starts with ten minutes of talking: what you want, how you live with your hair, how much time you have in the morning. Only then do we pick up the scissors.',
                photo='fixtures/atelier/sala.jpg', photo2='fixtures/atelier/ondas.jpg'),
            sec('gallery', 'spread', title_pt='Trabalho recente', title_en='Recent work', photos=[
                {'file': 'fixtures/atelier/lavagem.jpg', 'alt_pt': 'Lavagem de cabelo no lavatório do salão'},
                {'file': 'fixtures/atelier/brushing.jpg', 'alt_pt': 'Secagem com escova'},
                {'file': 'fixtures/atelier/espaco.jpg', 'alt_pt': 'A sala, com as cadeiras e os espelhos'},
                {'file': 'fixtures/atelier/ferramentas.jpg', 'alt_pt': 'Escovas e tesouras'}]),
            sec('team', intro_pt='Quatro pessoas, cada uma com a sua especialidade. Pode escolher com quem marca.', intro_en='Four people, each with their own speciality. You choose who you book with.'),
            sec('faq', items=[
                {'q_pt': 'É a primeira vez que venho. O que devo marcar?', 'a_pt': 'Marque o serviço que procura. Se não tiver a certeza entre dois, escolha o mais longo: acertamos o preço no fim.',
                 'q_en': 'It’s my first visit. What should I book?', 'a_en': 'Book the service you want. If you’re unsure between two, choose the longer one: we settle the price at the end.'},
                {'q_pt': 'Posso alterar ou cancelar?', 'a_pt': 'Sim, até 24 horas antes, pela ligação que recebe com a confirmação.',
                 'q_en': 'Can I change or cancel?', 'a_en': 'Yes, up to 24 hours before, through the link in your confirmation.'},
                {'q_pt': 'Têm estacionamento?', 'a_pt': 'Não. O parque do Príncipe Real fica a três minutos a pé e o metro do Rato a oito.',
                 'q_en': 'Is there parking?', 'a_en': 'No. The Príncipe Real car park is three minutes away on foot, and Rato metro is eight.'}]),
            sec('hours_location', note_pt='Primeiro andar, sem elevador. Toque à campainha «Lume».', note_en='First floor, no lift. Ring the bell marked «Lume».'),
            sec('cta', title_pt='Marque a sua hora', title_en='Book your time', text_pt='Escolha o serviço, a pessoa e a hora. Demora um minuto.', text_en='Choose the service, the person and the time. It takes a minute.'),
        ]),
    'services': [
        svc('Corte', 'Corte e secagem', 60, 42, 'Inclui conversa inicial, lavagem e secagem.', 'Cut', 'Cut and blow-dry', 'Includes consultation, wash and blow-dry.'),
        svc('Corte', 'Corte curto', 40, 28, cat_en='Cut', name_en='Short cut'),
        svc('Corte', 'Franja', 15, 8, cat_en='Cut', name_en='Fringe trim'),
        svc('Cor', 'Cor de raiz', 90, 48, cat_en='Colour', name_en='Root colour'),
        svc('Cor', 'Cor completa', 120, 68, cat_en='Colour', name_en='Full colour'),
        svc('Cor', 'Balayage', 180, 120, 'Com tonalização e secagem.', 'Colour', 'Balayage', 'With toning and blow-dry.'),
        svc('Cor', 'Tonalização', 45, 32, cat_en='Colour', name_en='Toning'),
        svc('Cuidado', 'Hidratação profunda', 45, 36, cat_en='Care', name_en='Deep conditioning'),
        svc('Cuidado', 'Brushing', 40, 24, cat_en='Care', name_en='Blow-dry'),
        svc('Cuidado', 'Penteado de cerimónia', 75, 58, cat_en='Care', name_en='Occasion styling'),
    ],
    'staff': [
        {'name': 'Helena Brandão', 'title_pt': 'Fundadora, corte', 'title_en': 'Founder, cuts', 'bio_pt': 'Corta cabelo há dezasseis anos, os últimos sete nesta casa.', 'bio_en': 'Cutting hair for sixteen years, the last seven in this house.', 'services': 'all', 'hours': WEEK},
        {'name': 'Rui Simões', 'title_pt': 'Cor e balayage', 'title_en': 'Colour and balayage', 'bio_pt': 'Especialista em louros e em corrigir cores feitas em casa.', 'bio_en': 'Specialist in blondes and in correcting home colour.', 'services': 'all', 'hours': WEEK},
        {'name': 'Madalena Couto', 'title_pt': 'Corte e penteados', 'title_en': 'Cuts and styling', 'bio_pt': 'Faz os penteados de cerimónia e os cortes curtos.', 'bio_en': 'Does occasion styling and short cuts.', 'services': 'all', 'hours': WEEK},
        {'name': 'Inês Vidal', 'title_pt': 'Cuidado e brushing', 'title_en': 'Care and blow-dry', 'bio_pt': 'Trata do cabelo entre cortes.', 'bio_en': 'Looks after hair between cuts.', 'services': 'all', 'hours': WEEK},
    ],
})

# 5. Noir: a barbershop in Porto.
SHOP = {'mon': ['10:00-20:00'], 'tue': ['10:00-20:00'], 'wed': ['10:00-20:00'], 'thu': ['10:00-20:00'], 'fri': ['10:00-21:00'], 'sat': ['09:00-18:00']}
write('ferro', {
    'slug': 'ferro', 'name': 'Ferro Barbearia', 'business_type': 'barber', 'status': 'demo',
    'default_locale': 'pt', 'timezone': 'Europe/Lisbon',
    'owner': {'email': 'ferro@fixtures.example', 'name': 'Vasco Meireles', 'password': 'fixture-ferro-2026'},
    'notify_owner_email': 'ferro@fixtures.example', 'booking': BOOKING, 'payments': MOCK,
    'site': family_site('noir', 'brasa', 'grotesk-inter',
        {'address': 'Rua do Almada 212', 'postal_code': '4050-032', 'city': 'Porto', 'map_url': 'https://maps.google.com/?q=Rua+do+Almada+212+Porto',
         'phone': '+351 220 000 712', 'whatsapp': '+351930000712', 'email': 'ola@ferro.example', 'instagram': '@ferro.barbearia', 'legal_name': 'Ferro Barbearia, Lda. (demonstração)'},
        [
            sec('hero', 'photo', headline_pt='Corte, barba e conversa.', headline_en='Cut, beard and conversation.',
                intro_pt='Três cadeiras na Rua do Almada, no centro do Porto. Marque a hora e sente-se: aqui não há fila.',
                intro_en='Three chairs on Rua do Almada, in the centre of Porto. Book a time and sit down: there is no queue here.',
                photo='navalha/cadeiras.jpg', openings=True),
            sec('services', 'rows', note_pt='Toque num serviço para marcar.', note_en='Tap a service to book.'),
            sec('gallery', 'strip', title_pt='Na cadeira', title_en='In the chair', photos=[
                {'file': 'navalha/corte.jpg', 'alt_pt': 'Corte com máquina'}, {'file': 'navalha/ferramentas.jpg', 'alt_pt': 'Máquinas, tesouras e pomadas'},
                {'file': 'navalha/loja.jpg', 'alt_pt': 'A barbearia à noite'}, {'file': 'navalha/tesouras.jpg', 'alt_pt': 'Tesouras e pentes sobre a toalha'}]),
            sec('team', intro_pt='Escolha o barbeiro ou marque com o primeiro livre.', intro_en='Choose your barber or book the first one free.'),
            sec('about', title_pt='A barbearia', title_en='The shop',
                body_pt='A Ferro abriu em 2021 numa antiga serralharia da Rua do Almada. Ficaram o chão de ferro e o balcão.\n\nTrabalhamos só com marcação. Chega, senta-se e sai à hora que combinámos.',
                body_en='Ferro opened in 2021 in a former ironworks on Rua do Almada. The iron floor and the counter stayed.\n\nWe work by appointment only. You arrive, sit down and leave at the time we agreed.',
                photo='navalha/loja.jpg'),
            sec('faq', items=[
                {'q_pt': 'Atendem sem marcação?', 'a_pt': 'Só se houver uma cadeira livre nesse momento. Com marcação, a hora é sua.', 'q_en': 'Do you take walk-ins?', 'a_en': 'Only if a chair is free at that moment. With a booking, the time is yours.'},
                {'q_pt': 'Como pago?', 'a_pt': 'Paga o sinal ao marcar, por MB WAY ou cartão, e o resto na barbearia.', 'q_en': 'How do I pay?', 'a_en': 'You pay the deposit when booking, by MB WAY or card, and the rest in the shop.'},
                {'q_pt': 'E se me atrasar?', 'a_pt': 'Guardamos a cadeira dez minutos. Depois disso, fazemos o que couber no tempo que sobra.', 'q_en': 'What if I’m late?', 'a_en': 'We hold the chair for ten minutes. After that, we do what fits in the time left.'}]),
            sec('hours_location'),
            sec('cta', title_pt='A sua cadeira está à espera', title_en='Your chair is waiting', text_pt='Escolha o serviço e a hora. Sinal por MB WAY ou cartão.', text_en='Choose the service and the time. Deposit by MB WAY or card.'),
        ], focal={'navalha/cadeiras.jpg': [50, 78]}),
    'services': [
        svc('Cabelo', 'Corte', 30, 16, cat_en='Hair', name_en='Haircut'),
        svc('Cabelo', 'Fade', 40, 19, 'Degradê à máquina, acabamento à navalha.', 'Hair', 'Fade', 'Clipper fade, razor finish.'),
        svc('Cabelo', 'Corte criança', 25, 12, 'Até aos 12 anos.', 'Hair', 'Kids’ cut', 'Up to 12 years old.'),
        svc('Barba', 'Barba à navalha', 30, 14, 'Toalha quente, navalha e bálsamo.', 'Beard', 'Razor shave', 'Hot towel, straight razor and balm.'),
        svc('Barba', 'Aparar barba', 20, 10, cat_en='Beard', name_en='Beard trim'),
        svc('Completo', 'Corte e barba', 55, 27, cat_en='Full service', name_en='Cut and beard'),
        svc('Completo', 'Fade e barba à navalha', 70, 31, cat_en='Full service', name_en='Fade and razor shave'),
    ],
    'staff': [
        {'name': 'Vasco Meireles', 'title_pt': 'Barbeiro, fundador', 'title_en': 'Barber, founder', 'bio_pt': 'Doze anos de cadeira. Fades e barbas à navalha.', 'bio_en': 'Twelve years at the chair. Fades and razor shaves.', 'services': 'all', 'hours': SHOP},
        {'name': 'Diogo Antunes', 'title_pt': 'Barbeiro', 'title_en': 'Barber', 'bio_pt': 'Cortes clássicos, à tesoura.', 'bio_en': 'Classic scissor cuts.', 'services': 'all', 'hours': SHOP},
        {'name': 'Samuel Pinho', 'title_pt': 'Barbeiro', 'title_en': 'Barber', 'bio_pt': 'O mais paciente com os miúdos.', 'bio_en': 'The most patient with kids.', 'services': 'all', 'hours': SHOP},
    ],
})

# 6. Future: a nail and aesthetics studio in Braga.
write('estudio-onze', {
    'slug': 'estudio-onze', 'name': 'Estúdio Onze', 'business_type': 'nails', 'status': 'demo',
    'default_locale': 'pt', 'timezone': 'Europe/Lisbon',
    'owner': {'email': 'onze@fixtures.example', 'name': 'Bárbara Lopes', 'password': 'fixture-onze-2026'},
    'notify_owner_email': 'onze@fixtures.example', 'booking': BOOKING, 'payments': MOCK,
    'site': family_site('future', 'cobalto', 'sora-inter',
        {'address': 'Avenida da Liberdade 411', 'postal_code': '4710-251', 'city': 'Braga', 'map_url': 'https://maps.google.com/?q=Avenida+da+Liberdade+411+Braga',
         'phone': '+351 253 000 811', 'whatsapp': '+351930000811', 'email': 'ola@estudioonze.example', 'instagram': '@estudio.onze', 'legal_name': 'Estúdio Onze, Lda. (demonstração)'},
        [
            sec('hero', 'photo', headline_pt='Unhas feitas ao milímetro.', headline_en='Nails, to the millimetre.',
                intro_pt='Gel, nail art e pedicure no centro de Braga. Material esterilizado à sua frente e hora marcada ao minuto.',
                intro_en='Gel, nail art and pedicure in the centre of Braga. Tools sterilised in front of you and appointments timed to the minute.',
                photo='esmalte/tartaruga.jpg', openings=False),
            sec('services', 'tiles', note_pt='Os preços incluem remoção do verniz anterior feito no estúdio.', note_en='Prices include removal of polish previously applied at the studio.'),
            sec('gallery', 'grid', title_pt='Feito no estúdio', title_en='Made in the studio', photos=[
                {'file': 'esmalte/francesa.jpg', 'alt_pt': 'Francesa clássica'}, {'file': 'esmalte/brilho.jpg', 'alt_pt': 'Tons pastel com brilho'},
                {'file': 'esmalte/natural.jpg', 'alt_pt': 'Gel em tom natural'}, {'file': 'esmalte/manicure.jpg', 'alt_pt': 'Manicure em curso'},
                {'file': 'esmalte/nude.jpg', 'alt_pt': 'Nude sobre unha natural'}, {'file': 'esmalte/tartaruga.jpg', 'alt_pt': 'Nail art tartaruga e preto'}]),
            sec('about', title_pt='O estúdio', title_en='The studio',
                body_pt='Somos duas técnicas e trabalhamos só com marcação, uma cliente de cada vez por mesa.\n\nUsamos material de uso único ou esterilizado em autoclave, aberto à sua frente. O gel é de marcas vendidas em farmácia, sem HEMA.',
                body_en='We are two technicians and work by appointment only, one client at a time per table.\n\nWe use single-use tools or tools sterilised in an autoclave, opened in front of you. The gel comes from pharmacy-sold, HEMA-free brands.',
                photo='esmalte/manicure.jpg'),
            sec('team'),
            sec('faq', items=[
                {'q_pt': 'Quanto tempo dura o gel?', 'a_pt': 'Entre três e quatro semanas, conforme o crescimento da unha.', 'q_en': 'How long does gel last?', 'a_en': 'Three to four weeks, depending on how fast your nails grow.'},
                {'q_pt': 'Removem gel feito noutro sítio?', 'a_pt': 'Sim. Marque «Remoção de gel» antes do serviço que pretende.', 'q_en': 'Do you remove gel done elsewhere?', 'a_en': 'Yes. Book «Gel removal» before the service you want.'},
                {'q_pt': 'Posso levar uma referência de nail art?', 'a_pt': 'Deve. Envie a imagem por WhatsApp depois de marcar, para confirmarmos o tempo necessário.', 'q_en': 'Can I bring a nail art reference?', 'a_en': 'Please do. Send the image on WhatsApp after booking so we can confirm the time needed.'}]),
            sec('hours_location'),
            sec('cta', title_pt='Marque em menos de um minuto', title_en='Book in under a minute', text_pt='Escolha o serviço, a técnica e a hora.', text_en='Choose the service, the technician and the time.'),
        ]),
    'services': [
        svc('Mãos', 'Manicure', 30, 14, cat_en='Hands', name_en='Manicure'),
        svc('Mãos', 'Verniz gel', 45, 22, 'Preparação de cutículas incluída.', 'Hands', 'Gel polish', 'Cuticle preparation included.'),
        svc('Mãos', 'Gel de construção', 90, 38, 'Alongamento com molde ou tip.', 'Hands', 'Builder gel', 'Extension with form or tip.'),
        svc('Mãos', 'Manutenção de gel', 75, 30, cat_en='Hands', name_en='Gel infill'),
        svc('Mãos', 'Remoção de gel', 20, 8, cat_en='Hands', name_en='Gel removal'),
        svc('Nail art', 'Nail art simples', 15, 6, 'Por mão: linhas, pontos, francesa.', 'Nail art', 'Simple nail art', 'Per hand: lines, dots, french.'),
        svc('Nail art', 'Nail art desenhada', 40, 18, 'Desenho à mão, a partir da sua referência.', 'Nail art', 'Hand-painted nail art', 'Painted by hand from your reference.'),
        svc('Pés', 'Pedicure', 45, 22, cat_en='Feet', name_en='Pedicure'),
        svc('Pés', 'Pedicure com verniz gel', 60, 30, cat_en='Feet', name_en='Pedicure with gel polish'),
    ],
    'staff': [
        {'name': 'Bárbara Lopes', 'title_pt': 'Técnica de unhas, fundadora', 'title_en': 'Nail technician, founder', 'bio_pt': 'Gel de construção e nail art desenhada.', 'bio_en': 'Builder gel and hand-painted nail art.', 'services': 'all', 'hours': WEEK},
        {'name': 'Daniela Reis', 'title_pt': 'Técnica de unhas e pedicure', 'title_en': 'Nail and pedicure technician', 'bio_pt': 'Manicure, verniz gel e pedicure.', 'bio_en': 'Manicure, gel polish and pedicure.', 'services': 'all', 'hours': WEEK},
    ],
})

print('wrote', sorted(os.listdir(ROOT)))
