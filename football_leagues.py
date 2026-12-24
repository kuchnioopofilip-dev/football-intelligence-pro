"""One catalogue for ESPN competitions, public offer matching and cup form."""
# code: (country, display name, exact Superbet category, exact tournament names)
EXTRA = {
    'gre.1': ('Grecja', 'Super League', 'Grecja', ('Grecja - Super League',)),
    'sco.1': ('Szkocja', 'Premiership', 'Szkocja', ('Szkocja - Premiership',)),
    'sco.2': ('Szkocja', 'Championship', 'Szkocja', ('Szkocja - Championship',)),
    'bel.1': ('Belgia', 'Pro League', 'Belgia', ('Belgia - Pro League',)),
    'aut.1': ('Austria', 'Bundesliga', 'Austria', ('Austria - Bundesliga',)),
    'den.1': ('Dania', 'Superliga', 'Dania', ('Dania - Superliga',)),
    'nor.1': ('Norwegia', 'Eliteserien', 'Norwegia', ('Norwegia - Eliteserien',)),
    'swe.1': ('Szwecja', 'Allsvenskan', 'Szwecja', ('Szwecja - Allsvenskan',)),
    'rsa.1': ('RPA', 'Premiership', 'RPA', ('RPA - Premiership',)),
    'crc.1': ('Kostaryka', 'Primera División', 'Kostaryka', ('Kostaryka - Primera Division - Apertura','Kostaryka - Primera Division - Clausura','Kostaryka - Primera Division - playoff')),
    'eng.3': ('Anglia', 'League One', 'Anglia', ('Anglia - League One',)),
    'eng.4': ('Anglia', 'League Two', 'Anglia', ('Anglia - League Two',)),
    'eng.5': ('Anglia', 'National League', 'Anglia', ('Anglia - National League',)),
    'esp.2': ('Hiszpania', 'La Liga 2', 'Hiszpania', ('Hiszpania - LaLiga 2',)),
    'ger.2': ('Niemcy', '2. Bundesliga', 'Niemcy', ('Niemcy - 2. Bundesliga','Niemcy - Bundesliga 2')),
    'ita.2': ('Włochy', 'Serie B', 'Włochy', ('Włochy - Serie B','Włochy - Serie B - playoff')),
    'fra.2': ('Francja', 'Ligue 2', 'Francja', ('Francja - Ligue 2',)),
    'ned.2': ('Holandia', 'Eerste Divisie', 'Holandia', ('Holandia - Eerste Divisie',)),
    'aus.1': ('Australia', 'A-League', 'Australia', ('Australia - A-League',)),
    'jpn.1': ('Japonia', 'J1 League', 'Japonia', ('Japonia - J1 League',)),
    'ind.1': ('Indie', 'Super League', 'Indie', ('Indie - Super League',)),
    'usa.1': ('USA', 'MLS', 'USA', ('USA - MLS','USA - MLS - playoff')),
    'mex.1': ('Meksyk', 'Liga MX', 'Meksyk', ('Meksyk - Liga MX - Apertura','Meksyk - Liga MX - Clausura','Meksyk - Liga MX - playoff')),
    'eng.fa': ('Anglia', 'FA Cup', 'Anglia', ('Anglia - Puchar FA',)),
    'eng.charity': ('Anglia', 'Tarcza Wspólnoty', 'Anglia', ('Anglia - Tarcza Wspólnoty','Anglia - Community Shield','Anglia - Superpuchar')),
    'sco.tennents': ('Szkocja', 'Puchar Szkocji', 'Szkocja', ('Szkocja - Puchar',)),
    'sco.cis': ('Szkocja', 'Puchar Ligi', 'Szkocja', ('Szkocja - Puchar Ligi - playoff','Szkocja - Puchar Ligi')),
    'sco.challenge': ('Szkocja', 'Challenge Cup', 'Szkocja', ('Szkocja - Challenge Cup',)),
    'ger.dfb_pokal': ('Niemcy', 'DFB-Pokal', 'Niemcy', ('Niemcy - Puchar',)),
    'fra.coupe_de_france': ('Francja', 'Coupe de France', 'Francja', ('Francja - Puchar',)),
    'ned.cup': ('Holandia', 'KNVB Beker', 'Holandia', ('Holandia - Puchar',)),
    'por.taca.portugal': ('Portugalia', 'Taça de Portugal', 'Portugalia', ('Portugalia - Puchar',)),
    'ksa.kings.cup': ('Arabia Saudyjska', 'King’s Cup', 'Arabia Saudyjska', ('Arabia Saudyjska - Puchar',)),
    'esp.super_cup': ('Hiszpania', 'Superpuchar', 'Hiszpania', ('Hiszpania - Superpuchar',)),
    'ita.super_cup': ('Włochy', 'Superpuchar', 'Włochy', ('Włochy - Superpuchar',)),
    'fra.super_cup': ('Francja', 'Superpuchar', 'Francja', ('Francja - Superpuchar',)),
    'ger.super_cup': ('Niemcy', 'Superpuchar', 'Niemcy', ('Niemcy - Superpuchar',)),
    'ned.supercup': ('Holandia', 'Superpuchar', 'Holandia', ('Holandia - Superpuchar',)),
    'uefa.super_cup': ('Europa', 'Superpuchar UEFA', 'Międzynarodowe', ('Superpuchar UEFA','UEFA - Superpuchar')),
}

EXTRA_ESPN = {code: (country, name) for code, (country, name, _, _) in EXTRA.items()}
EXTRA_SUPERBET = {code: (cat, *tours) for code, (_, _, cat, tours) in EXTRA.items()}
EXTRA_LABELS = {code: f'{name} ({country})' for code, (country, name) in EXTRA_ESPN.items()}
EXTRA_CUP_HISTORY = {
    'eng.fa': ('eng.1','eng.2','eng.3','eng.4','eng.5'),
    'eng.charity': ('eng.1',),
    'sco.tennents': ('sco.1','sco.2'),
    'sco.cis': ('sco.1','sco.2'),
    'sco.challenge': ('sco.2','sco.1'),
    'ger.dfb_pokal': ('ger.1','ger.2'),
    'fra.coupe_de_france': ('fra.1','fra.2'),
    'ned.cup': ('ned.1','ned.2'),
    'por.taca.portugal': ('por.1',),
    'ksa.kings.cup': ('ksa.1',),
    'esp.super_cup': ('esp.1',),
    'ita.super_cup': ('ita.1',),
    'fra.super_cup': ('fra.1',),
    'ger.super_cup': ('ger.1',),
    'ned.supercup': ('ned.1',),
    'uefa.super_cup': ('uefa.champions','uefa.europa'),
}

# These competitions exist in the public offer but lack a confirmed ESPN
# competition feed. Only show their actual scheduled fixtures, never synthesize
# ESPN identities, historical statistics, or model predictions.
SCHEDULE_ONLY = {
    'sb.ksa.supercup': ('Arabia Saudyjska','Superpuchar','Arabia Saudyjska','Arabia Saudyjska - Superpuchar'),
    'sb.gre.cup': ('Grecja','Puchar Grecji','Grecja','Grecja - Puchar'),
    'sb.tur.cup': ('Turcja','Puchar Turcji','Turcja','Turcja - Puchar'),
    'sb.alg.2': ('Algieria','Ligue 2 – obie grupy','Algieria','Algieria - Ligue 2'),
    'sb.egy.1': ('Egipt','Premier League','Egipt','Egipt - Premier League'),
    'sb.sco.3': ('Szkocja','League One','Szkocja','Szkocja - League 1'),
    'sb.sco.4': ('Szkocja','League Two','Szkocja','Szkocja - League 2'),
}

from football_expanded_catalog import EXPANDED_SCHEDULE
SCHEDULE_ONLY.update(EXPANDED_SCHEDULE)
