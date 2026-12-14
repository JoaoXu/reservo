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
            {'type': 'hero', 'variant': 'split', 'data': {'headline_pt': 'Rosto, corpo, pestanas e unhas, num só sítio.', 'intro_pt': 'Cinco esteticistas e mais de cinquenta tratamentos, no centro de Coimbra.', 'photo': 'esmalte/sala.jpg', 'openings': True}},
            {'type': 'services', 'variant': 'list', 'data': {}},
            {'type': 'team', 'variant': 'grid', 'data': {}},
            {'type': 'gallery', 'variant': 'masonry', 'data': {'photos': [{'file': 'esmalte/bancada.jpg'}, {'file': 'esmalte/paleta.jpg'}, {'file': 'mare/oleos.jpg'}]}},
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
            {'type': 'hero', 'variant': 'editorial', 'data': {'headline_pt': 'Cortes que crescem bem.', 'headline_en': 'Cuts that grow out well.', 'intro_pt': 'Corte, cor e cuidado no Bairro Alto, com tempo para conversar sobre o que quer.', 'intro_en': 'Cut, colour and care in Bairro Alto, with time to talk about what you want.', 'photo': 'navalha/corte.jpg', 'openings': False}},
            {'type': 'about', 'variant': 'photo_right', 'data': {'body_pt': 'Abrimos em 2018 num primeiro andar com janelas altas. Cada marcação começa com dez minutos de conversa, antes da tesoura.', 'body_en': 'We opened in 2018 on a first floor with tall windows. Every booking starts with ten minutes of talking, before the scissors.', 'photo': 'navalha/loja.jpg'}},
            {'type': 'services', 'variant': 'list', 'data': {}},
            {'type': 'team', 'variant': 'grid', 'data': {}},
            {'type': 'gallery', 'variant': 'grid', 'data': {'photos': [{'file': 'navalha/tesouras.jpg'}, {'file': 'navalha/cadeiras.jpg'}, {'file': 'esmalte/sala.jpg'}, {'file': 'mare/toalhas.jpg'}, {'file': 'navalha/ferramentas.jpg'}]}},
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
        {'name': 'Marta Reis', 'title_pt': 'Fundadora, corte e cor', 'title_en': 'Founder, cut and colour', 'photo': 'navalha/corte.jpg', 'services': 'all', 'hours': WEEK},
        {'name': 'Tiago Alves', 'title_pt': 'Corte masculino', 'title_en': 'Men’s cuts', 'photo': 'navalha/tesouras.jpg', 'services': 'all', 'hours': WEEK},
        {'name': 'Leonor Faria', 'title_pt': 'Cor e balayage', 'title_en': 'Colour and balayage', 'photo': 'esmalte/paleta.jpg', 'services': 'all', 'hours': WEEK},
        {'name': 'Nuno Vaz', 'title_pt': 'Penteados', 'title_en': 'Styling', 'services': 'all', 'hours': WEEK},
    ],
})
print('wrote', sorted(os.listdir(ROOT)))
